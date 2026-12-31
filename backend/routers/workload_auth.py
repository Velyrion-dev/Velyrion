"""Workload Identity Federation Router — Passwordless OIDC/JWKS token exchange for AWS, Azure, GCP, and Kubernetes agents."""

import fnmatch
import ipaddress
import logging
import socket
from datetime import datetime, timedelta, timezone
from urllib.parse import urlparse

import httpx
from fastapi import APIRouter, Depends, HTTPException
import jwt as pyjwt
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from auth import JWT_ALGORITHM, JWT_SECRET, get_current_user
from database import get_db
from models import Organization, User, WorkloadProvider
from routers.user_scope import get_user_org_id, require_admin_access

logger = logging.getLogger("velyrion.workload")

router = APIRouter(tags=["workload-identity"])

_JWKS_CACHE: dict[str, tuple[datetime, dict]] = {}

_PRIVATE_NETS = [
    ipaddress.ip_network("10.0.0.0/8"),
    ipaddress.ip_network("172.16.0.0/12"),
    ipaddress.ip_network("192.168.0.0/16"),
    ipaddress.ip_network("169.254.0.0/16"),
    ipaddress.ip_network("127.0.0.0/8"),
    ipaddress.ip_network("::1/128"),
    ipaddress.ip_network("fc00::/7"),
    ipaddress.ip_network("fe80::/10"),
]


def _validate_jwks_url(url: str) -> None:
    parsed = urlparse(url)
    if parsed.scheme != "https" or not parsed.hostname:
        raise HTTPException(400, "jwks_url must use https with a valid hostname")
    try:
        for _, _, _, _, addr in socket.getaddrinfo(parsed.hostname, None):
            ip = ipaddress.ip_address(addr[0])
            if any(ip in net for net in _PRIVATE_NETS):
                raise HTTPException(400, "jwks_url cannot point to a private or link-local IP")
    except socket.gaierror:
        raise HTTPException(400, "Cannot resolve jwks_url hostname")


class WorkloadProviderCreate(BaseModel):
    name: str
    cloud: str = "aws"  # aws | azure | gcp | kubernetes | custom
    issuer: str
    audience: str = "velyrion"
    jwks_url: str = ""
    subject_pattern: str = "*"
    inline_jwks: dict | None = None


class WorkloadTokenExchangeRequest(BaseModel):
    org_id: str | None = None
    org_slug: str | None = None
    assertion: str
    provider_id: str | None = None


def _serialize_provider(p: WorkloadProvider) -> dict:
    return {
        "provider_id": p.provider_id,
        "org_id": p.org_id,
        "name": p.name,
        "cloud": p.cloud,
        "issuer": p.issuer,
        "audience": p.audience,
        "jwks_url": p.jwks_url,
        "subject_pattern": p.subject_pattern,
        "has_inline_jwks": bool(p.inline_jwks),
        "enabled": p.enabled,
        "created_at": str(p.created_at),
    }


async def _fetch_jwks(provider: WorkloadProvider) -> dict:
    if provider.inline_jwks and isinstance(provider.inline_jwks, dict):
        return provider.inline_jwks
    if not provider.jwks_url:
        raise HTTPException(400, "Workload provider has neither jwks_url nor inline_jwks configured")

    now = datetime.now(timezone.utc)
    cached = _JWKS_CACHE.get(provider.jwks_url)
    if cached and cached[0] > now:
        return cached[1]

    async with httpx.AsyncClient(timeout=5.0) as client:
        resp = await client.get(provider.jwks_url)
        if resp.status_code != 200:
            raise HTTPException(502, f"Failed to fetch OIDC JWKS from issuer (HTTP {resp.status_code})")
        jwks_data = resp.json()
    _JWKS_CACHE[provider.jwks_url] = (now + timedelta(minutes=10), jwks_data)
    return jwks_data


@router.get("/api/workload-providers")
async def list_workload_providers(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    org_id = await get_user_org_id(user, db)
    if not org_id:
        return []
    rows = (
        await db.execute(
            select(WorkloadProvider)
            .where(WorkloadProvider.org_id == org_id, WorkloadProvider.enabled == True)
            .order_by(WorkloadProvider.created_at.desc())
        )
    ).scalars().all()
    return [_serialize_provider(r) for r in rows]


@router.post("/api/workload-providers", status_code=201)
async def create_workload_provider(
    req: WorkloadProviderCreate,
    user: User = Depends(require_admin_access),
    db: AsyncSession = Depends(get_db),
):
    org_id = await get_user_org_id(user, db)
    if not org_id:
        raise HTTPException(400, "Organization membership required to configure workload identity federation")
    cloud = req.cloud.strip().lower()
    if cloud not in ("aws", "azure", "gcp", "kubernetes", "custom"):
        raise HTTPException(400, "cloud must be one of: aws, azure, gcp, kubernetes, custom")
    if req.jwks_url.strip():
        _validate_jwks_url(req.jwks_url.strip())
    elif not req.inline_jwks:
        raise HTTPException(400, "Provide either jwks_url or inline_jwks")

    row = WorkloadProvider(
        org_id=org_id,
        name=req.name.strip(),
        cloud=cloud,
        issuer=req.issuer.strip(),
        audience=req.audience.strip() or "velyrion",
        jwks_url=req.jwks_url.strip(),
        subject_pattern=req.subject_pattern.strip() or "*",
        inline_jwks=req.inline_jwks,
        created_by=user.user_id,
    )
    db.add(row)
    await db.commit()
    await db.refresh(row)
    return _serialize_provider(row)


@router.delete("/api/workload-providers/{provider_id}")
async def delete_workload_provider(
    provider_id: str,
    user: User = Depends(require_admin_access),
    db: AsyncSession = Depends(get_db),
):
    org_id = await get_user_org_id(user, db)
    row = await db.get(WorkloadProvider, provider_id)
    if not row or row.org_id != org_id:
        raise HTTPException(404, "Workload provider not found")
    await db.delete(row)
    await db.commit()
    return {"deleted": True, "provider_id": provider_id}


@router.post("/api/auth/workload")
async def exchange_workload_token(
    req: WorkloadTokenExchangeRequest,
    db: AsyncSession = Depends(get_db),
):
    """Exchange a signed AWS/Azure/GCP/Kubernetes OIDC assertion for a short-lived Velyrion workload JWT."""
    org_id = req.org_id
    if not org_id and req.org_slug:
        org = (await db.execute(select(Organization).where(Organization.slug == req.org_slug.strip()))).scalar_one_or_none()
        if org:
            org_id = org.org_id
    if not org_id:
        raise HTTPException(400, "org_id or org_slug is required")

    try:
        unverified_claims = pyjwt.decode(req.assertion, options={"verify_signature": False})
        unverified_hdr = pyjwt.get_unverified_header(req.assertion)
    except Exception:
        raise HTTPException(401, "Malformed workload JWT assertion")

    iss = str(unverified_claims.get("iss", "")).strip()
    stmt = select(WorkloadProvider).where(
        WorkloadProvider.org_id == org_id,
        WorkloadProvider.enabled == True,
    )
    if req.provider_id:
        stmt = stmt.where(WorkloadProvider.provider_id == req.provider_id)
    elif iss:
        stmt = stmt.where(WorkloadProvider.issuer == iss)

    provider = (await db.execute(stmt)).scalars().first()
    if not provider:
        raise HTTPException(401, "No matching enabled workload identity provider for organization/issuer")

    jwks_data = await _fetch_jwks(provider)
    keys = jwks_data.get("keys", []) if isinstance(jwks_data, dict) else []
    kid = unverified_hdr.get("kid")
    candidate_key = None
    for k in keys:
        if kid and k.get("kid") == kid:
            candidate_key = k
            break
    if not candidate_key and keys:
        candidate_key = keys[0]
    if not candidate_key:
        raise HTTPException(401, "No matching signing key found in OIDC JWKS")

    try:
        jwk_key = pyjwt.PyJWK.from_dict(candidate_key).key
        verified = pyjwt.decode(
            req.assertion,
            jwk_key,
            algorithms=["RS256", "ES256"],
            audience=provider.audience,
            issuer=provider.issuer,
        )
    except Exception as exc:
        raise HTTPException(401, f"Workload OIDC verification failed: {exc}")

    sub = str(verified.get("sub", ""))
    if provider.subject_pattern and provider.subject_pattern != "*":
        if not fnmatch.fnmatch(sub, provider.subject_pattern):
            raise HTTPException(403, f"Workload subject '{sub}' does not match allowed pattern '{provider.subject_pattern}'")

    now = datetime.now(timezone.utc)
    expires = now + timedelta(minutes=15)
    workload_token = pyjwt.encode(
        {
            "sub": sub or provider.provider_id,
            "org_id": org_id,
            "provider_id": provider.provider_id,
            "cloud": provider.cloud,
            "type": "workload",
            "exp": expires,
            "iat": now,
        },
        JWT_SECRET,
        algorithm=JWT_ALGORITHM,
    )
    logger.info(f"Issued 15m workload token for org={org_id} cloud={provider.cloud} sub={sub}")
    return {
        "access_token": workload_token,
        "token_type": "bearer",
        "expires_in": 900,
        "org_id": org_id,
        "cloud": provider.cloud,
        "subject": sub,
    }
