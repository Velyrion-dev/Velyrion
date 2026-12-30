"""API Keys Router — per-organization `vlr_sk_...` keys for SDK and agent authentication."""

import hashlib
import secrets
from datetime import datetime, timedelta
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from database import get_db
from models import ApiKey, Organization, User
from routers.user_scope import get_user_org_id, require_operator_access

router = APIRouter(prefix="/api/api-keys", tags=["api-keys"])

VALID_API_KEY_SCOPES = frozenset({"*", "events:write", "agents:read", "mcp:invoke", "approvals:read"})


class ApiKeyCreate(BaseModel):
    name: str
    scopes: list[str] = Field(default_factory=lambda: ["*"])
    expires_in_days: int | None = Field(default=None, ge=1, le=365)


class ApiKeyInfo(BaseModel):
    key_id: str
    name: str
    key_prefix: str
    scopes: list[str] = ["*"]
    expires_at: str | None = None
    active: bool
    last_used_at: str | None = None
    created_at: str


class ApiKeyCreated(ApiKeyInfo):
    secret_key: str


def hash_api_key(raw_key: str) -> str:
    return hashlib.sha256(raw_key.encode("utf-8")).hexdigest()


async def resolve_sdk_org_id(
    request: Request,
    db: AsyncSession,
    required_scope: str | None = None,
) -> str | None:
    """
    Validate an incoming SDK API key (`x-api-key` or `Authorization: Bearer vlr_sk_...`).
    Enforces org suspension, key expiration, and optional least-privilege scopes.
    Returns the owning org_id if valid, raises 401/403 on failure,
    or returns None if no SDK API key header was provided.
    """
    raw_key = request.headers.get("x-api-key", "").strip()
    if not raw_key:
        auth_hdr = request.headers.get("authorization", "").strip()
        if auth_hdr.lower().startswith("bearer "):
            candidate = auth_hdr[7:].strip()
            if candidate.startswith("vlr_sk_"):
                raw_key = candidate

    if not raw_key:
        return None

    # Allow legacy global VELYRION_API_KEY if configured
    import os
    legacy_key = os.getenv("VELYRION_API_KEY", "").strip()
    if legacy_key and secrets.compare_digest(raw_key, legacy_key):
        return "__legacy__"

    key_hash = hash_api_key(raw_key)
    result = await db.execute(select(ApiKey).where(ApiKey.key_hash == key_hash))
    record = result.scalar_one_or_none()
    if not record or not record.active or not secrets.compare_digest(record.key_hash, key_hash):
        raise HTTPException(status_code=401, detail="Invalid or revoked API key")

    if record.expires_at and record.expires_at < datetime.utcnow():
        raise HTTPException(status_code=401, detail="API key expired")

    org = await db.get(Organization, record.org_id)
    if org and getattr(org, "is_suspended", False):
        reason = getattr(org, "suspended_reason", "") or "Contact platform support."
        raise HTTPException(status_code=403, detail=f"Organization suspended. {reason}")

    key_scopes = list(record.scopes or ["*"])
    if required_scope and "*" not in key_scopes and required_scope not in key_scopes:
        raise HTTPException(
            status_code=403,
            detail=f"API key missing required scope '{required_scope}'",
        )

    record.last_used_at = datetime.utcnow()
    await db.flush()
    return record.org_id


@router.get("", response_model=list[ApiKeyInfo])
async def list_api_keys(
    user: User = Depends(require_operator_access),
    db: AsyncSession = Depends(get_db),
):
    """List all API keys belonging to the user's organization (Admin/Operator only)."""
    org_id = await get_user_org_id(user, db)
    if not org_id:
        return []
    result = await db.execute(
        select(ApiKey)
        .where(ApiKey.org_id == org_id, ApiKey.active == True)
        .order_by(ApiKey.created_at.desc())
    )
    keys = result.scalars().all()
    return [
        ApiKeyInfo(
            key_id=k.key_id,
            name=k.name,
            key_prefix=k.key_prefix,
            scopes=list(k.scopes or ["*"]),
            expires_at=k.expires_at.isoformat() if getattr(k, "expires_at", None) else None,
            active=k.active,
            last_used_at=k.last_used_at.isoformat() if k.last_used_at else None,
            created_at=k.created_at.isoformat() if k.created_at else "",
        )
        for k in keys
    ]


@router.post("", response_model=ApiKeyCreated, status_code=201)
async def create_api_key(
    body: ApiKeyCreate,
    user: User = Depends(require_operator_access),
    db: AsyncSession = Depends(get_db),
):
    """Generate a new `vlr_sk_...` organization API key. Plaintext is returned once."""
    name = body.name.strip()
    if not name:
        raise HTTPException(400, "Key name is required")
    org_id = await get_user_org_id(user, db)
    if not org_id:
        raise HTTPException(400, "You must belong to an organization to create API keys")

    raw_scopes = [s.strip() for s in (body.scopes or ["*"]) if s.strip()]
    if not raw_scopes:
        raw_scopes = ["*"]
    invalid = [s for s in raw_scopes if s not in VALID_API_KEY_SCOPES]
    if invalid:
        raise HTTPException(400, f"Invalid scope(s): {invalid}. Valid: {sorted(VALID_API_KEY_SCOPES)}")

    expires_at = (datetime.utcnow() + timedelta(days=body.expires_in_days)) if body.expires_in_days else None
    raw_secret = f"vlr_sk_{secrets.token_hex(24)}"
    prefix = f"{raw_secret[:14]}..."
    record = ApiKey(
        org_id=org_id,
        created_by=user.user_id,
        name=name,
        key_prefix=prefix,
        key_hash=hash_api_key(raw_secret),
        scopes=raw_scopes,
        expires_at=expires_at,
        active=True,
    )
    db.add(record)
    await db.commit()
    await db.refresh(record)

    return ApiKeyCreated(
        key_id=record.key_id,
        name=record.name,
        key_prefix=record.key_prefix,
        scopes=list(record.scopes or ["*"]),
        expires_at=record.expires_at.isoformat() if record.expires_at else None,
        active=record.active,
        last_used_at=None,
        created_at=record.created_at.isoformat() if record.created_at else "",
        secret_key=raw_secret,
    )


@router.delete("/{key_id}")
async def revoke_api_key(
    key_id: str,
    user: User = Depends(require_operator_access),
    db: AsyncSession = Depends(get_db),
):
    """Revoke an organization API key."""
    org_id = await get_user_org_id(user, db)
    record = await db.get(ApiKey, key_id)
    if not record or record.org_id != org_id:
        raise HTTPException(404, "API key not found")
    record.active = False
    await db.commit()
    return {"message": f"API key '{record.name}' revoked", "key_id": key_id}
