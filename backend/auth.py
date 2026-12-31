"""Authentication utilities — JWT tokens, password hashing, FastAPI dependencies."""

import hmac
import os
import secrets
import uuid
from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
import jwt
from jwt import InvalidTokenError as JWTError
import bcrypt
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from database import get_db
from models import User, UserRole, OrgMembership, Organization

# ── Configuration ────────────────────────────────────────────────────────────

import env_config

_jwt_secret = os.getenv("JWT_SECRET", "").strip()
if not _jwt_secret:
    import logging
    import warnings
    if env_config.IS_STRICT:
        logging.getLogger("velyrion.auth").critical(
            f"JWT_SECRET is NOT set in {env_config.ENV_NAME}! Ephemeral keys invalidate all sessions on restart."
        )
    warnings.warn("JWT_SECRET not set — using dev-only fallback. NEVER use in production!", stacklevel=2)
    _jwt_secret = "velyrion-dev-only-NOT-FOR-PRODUCTION-" + os.urandom(8).hex()

JWT_SECRET = _jwt_secret
JWT_ALGORITHM = os.getenv("JWT_ALGORITHM", "HS256")
ACCESS_TOKEN_EXPIRE_MINUTES = int(os.getenv("ACCESS_TOKEN_EXPIRE_MINUTES", "60"))
REFRESH_TOKEN_EXPIRE_DAYS = int(os.getenv("REFRESH_TOKEN_EXPIRE_DAYS", "7"))

GOOGLE_CLIENT_ID = os.getenv("GOOGLE_CLIENT_ID", "")
GOOGLE_CLIENT_SECRET = os.getenv("GOOGLE_CLIENT_SECRET", "")

# ── Password Hashing ────────────────────────────────────────────────────────


# Precomputed dummy hash used when a user/password hash is absent so login timing stays uniform.
_DUMMY_BCRYPT_HASH = bcrypt.hashpw(secrets.token_bytes(32), bcrypt.gensalt()).decode("utf-8")


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")


def verify_password(plain_password: str, hashed_password: str) -> bool:
    return bcrypt.checkpw(plain_password.encode("utf-8"), hashed_password.encode("utf-8"))


def verify_password_constant_time(plain_password: str, hashed_password: Optional[str]) -> bool:
    """Always run bcrypt verification (against a dummy hash if missing) to prevent email enumeration timing leaks."""
    target = hashed_password if hashed_password else _DUMMY_BCRYPT_HASH
    try:
        matched = bcrypt.checkpw(plain_password.encode("utf-8"), target.encode("utf-8"))
    except ValueError:
        return False
    return bool(hashed_password) and matched


# ── JWT Token Creation ───────────────────────────────────────────────────────

def create_access_token(
    user_id: str,
    email: str,
    role: str,
    name: str = "",
    expires_minutes: Optional[int] = None,
) -> str:
    """Create an access token (60 min default, or explicit expires_minutes)."""
    ttl = ACCESS_TOKEN_EXPIRE_MINUTES if expires_minutes is None else expires_minutes
    expire = datetime.now(timezone.utc) + timedelta(minutes=ttl)
    payload = {
        "sub": user_id,
        "email": email,
        "role": role,
        "name": name,
        "type": "access",
        "exp": expire,
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGORITHM)


def create_refresh_token(user_id: str) -> tuple[str, datetime]:
    """Create a long-lived refresh token (7 day default). Returns (token, expires_at)."""
    expire_utc = datetime.now(timezone.utc) + timedelta(days=REFRESH_TOKEN_EXPIRE_DAYS)
    payload = {
        "sub": user_id,
        "type": "refresh",
        "jti": uuid.uuid4().hex,
        "exp": expire_utc,
    }
    token = jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGORITHM)
    return token, expire_utc.replace(tzinfo=None)


def decode_token(token: str) -> dict:
    """Decode and validate a JWT token. Raises JWTError on failure."""
    return jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGORITHM])


# ── FastAPI Security Dependencies ────────────────────────────────────────────

security = HTTPBearer(auto_error=False)


async def load_user_with_membership(user_id: str, db: AsyncSession) -> Optional[User]:
    """Load User and their active OrgMembership in a single SQL LEFT JOIN round-trip."""
    rows = (
        await db.execute(
            select(User, OrgMembership)
            .outerjoin(OrgMembership, OrgMembership.user_id == User.user_id)
            .where(User.user_id == user_id)
        )
    ).all()
    if not rows:
        return None
    user = rows[0][0]
    memberships = [m for _, m in rows if m is not None]
    chosen = None
    if user.active_org_id:
        chosen = next((m for m in memberships if m.org_id == user.active_org_id), None)
    if chosen is None and memberships:
        chosen = memberships[0]
    setattr(user, "_prefetched_membership", chosen)
    setattr(user, "_prefetched_membership_loaded", True)
    return user


ACCESS_COOKIE_NAME = "velyrion_access"
REFRESH_COOKIE_NAME = "velyrion_refresh"
CSRF_COOKIE_NAME = "velyrion_csrf"
_CSRF_METHODS = frozenset({"POST", "PUT", "PATCH", "DELETE"})

_SUSPENDED_ORG_EXEMPT_PATHS = frozenset({
    "/api/auth/me",
    "/api/auth/logout",
    "/api/auth/send-verification",
    "/api/auth/verify-email",
    "/api/org/my-orgs",
    "/api/org/switch",
})


def extract_access_token(request: Request) -> tuple[Optional[str], bool]:
    """Return (raw_jwt, via_cookie) checking Bearer header first, then HttpOnly cookie."""
    auth_hdr = request.headers.get("authorization", "").strip()
    if auth_hdr.lower().startswith("bearer "):
        tok = auth_hdr[7:].strip()
        if tok and not tok.startswith("vlr_sk_"):
            return tok, False
    cookie_tok = request.cookies.get(ACCESS_COOKIE_NAME)
    if cookie_tok:
        return cookie_tok, True
    return None, False


def enforce_csrf_if_cookie(request: Request, via_cookie: bool) -> None:
    if via_cookie and request.method.upper() in _CSRF_METHODS:
        csrf_cookie = request.cookies.get(CSRF_COOKIE_NAME, "")
        csrf_header = request.headers.get("x-csrf-token", "")
        if not csrf_cookie or not csrf_header or not hmac.compare_digest(csrf_cookie, csrf_header):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="CSRF validation failed. Missing or invalid X-CSRF-Token header.",
            )


async def assert_org_active(org_id: Optional[str], db: AsyncSession) -> None:
    """Raise 403 if the given organization is suspended."""
    if not org_id or org_id == "__legacy__":
        return
    org = await db.get(Organization, org_id)
    if org and getattr(org, "is_suspended", False):
        reason = getattr(org, "suspended_reason", "") or "Contact platform support."
        raise HTTPException(status_code=403, detail=f"Organization suspended. {reason}")


async def assert_user_and_org_active(user: User, db: AsyncSession, *, check_org: bool = True) -> None:
    """Raise 403 if user is suspended, or (for non-platform-admins) their active org is suspended."""
    if getattr(user, "is_suspended", False):
        reason = getattr(user, "suspended_reason", "") or "Contact platform support."
        raise HTTPException(status_code=403, detail=f"Account suspended. {reason}")
    if not check_org:
        return
    user_role = user.role.value if hasattr(user.role, "value") else str(user.role)
    if user_role == UserRole.ADMIN.value:
        return
    membership = getattr(user, "_prefetched_membership", None)
    if membership is None and not getattr(user, "_prefetched_membership_loaded", False):
        loaded = await load_user_with_membership(user.user_id, db)
        membership = getattr(loaded, "_prefetched_membership", None) if loaded else None
    if membership and membership.org_id:
        await assert_org_active(membership.org_id, db)


async def get_current_user(
    request: Request,
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(security),
    db: AsyncSession = Depends(get_db),
) -> User:
    """
    FastAPI dependency: extract and validate JWT from Bearer header (SDK/API)
    or HttpOnly cookie (browser sessions, enforcing CSRF double-submit on mutations).
    Returns the User object (with active OrgMembership prefetched), or raises 401/403.
    """
    if credentials and credentials.credentials:
        raw_token, via_cookie = credentials.credentials, False
    else:
        raw_token, via_cookie = extract_access_token(request)

    if not raw_token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Not authenticated. Provide a Bearer token or session cookie.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    enforce_csrf_if_cookie(request, via_cookie)

    try:
        payload = decode_token(raw_token)
        if payload.get("type") != "access":
            raise HTTPException(status_code=401, detail="Invalid token type")

        user_id = payload.get("sub")
        if not user_id:
            raise HTTPException(status_code=401, detail="Invalid token payload")

    except JWTError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token expired or invalid. Please login again.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    user = await load_user_with_membership(user_id, db)
    if not user:
        raise HTTPException(status_code=401, detail="User not found")
    await assert_user_and_org_active(user, db, check_org=request.url.path not in _SUSPENDED_ORG_EXEMPT_PATHS)
    return user


async def get_optional_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(security),
    db: AsyncSession = Depends(get_db),
) -> Optional[User]:
    """Like get_current_user but returns None instead of raising 401."""
    if not credentials:
        return None
    try:
        payload = decode_token(credentials.credentials)
        if payload.get("type") != "access":
            return None
        user_id = payload.get("sub")
        if not user_id:
            return None
        user = await db.get(User, user_id)
        if not user or getattr(user, "is_suspended", False):
            return None
        return user
    except JWTError:
        return None


def require_role(*roles: UserRole):
    """
    Dependency factory: require the user has one of the specified roles.

    Usage:
        @router.post("/admin-action")
        async def admin_only(user: User = Depends(require_role(UserRole.ADMIN))):
            ...
    """
    async def _check(user: User = Depends(get_current_user)) -> User:
        user_role = user.role.value if hasattr(user.role, "value") else str(user.role)
        allowed = [r.value if hasattr(r, "value") else str(r) for r in roles]
        if user_role not in allowed:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Insufficient permissions. Required: {', '.join(allowed)}",
            )
        return user
    return _check
