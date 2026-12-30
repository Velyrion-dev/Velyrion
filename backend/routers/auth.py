"""Auth Router — signup, login, MFA/TOTP, email verification, Google OAuth, HttpOnly cookies + CSRF, refresh, ws-token."""

import logging
import os
import re
import secrets as _secrets
import uuid
from datetime import datetime

import httpx
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, Response
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

import env_config
from auth import (
    ACCESS_COOKIE_NAME,
    ACCESS_TOKEN_EXPIRE_MINUTES,
    CSRF_COOKIE_NAME,
    GOOGLE_CLIENT_ID,
    REFRESH_COOKIE_NAME,
    REFRESH_TOKEN_EXPIRE_DAYS,
    create_access_token,
    create_refresh_token,
    decode_token,
    get_current_user,
    hash_password,
    verify_password_constant_time,
)
from database import get_db
from engines.mfa import (
    build_otpauth_uri,
    consume_backup_code,
    decrypt_mfa_secret,
    encrypt_mfa_secret,
    generate_backup_codes,
    generate_totp_secret,
    verify_totp,
)
from models import Organization, OrgMembership, OrgRole, RefreshToken, User, UserRole

logger = logging.getLogger("velyrion.auth")

router = APIRouter(prefix="/api/auth", tags=["auth"])


# ── Request/Response Schemas ─────────────────────────────────────────────────

class SignupRequest(BaseModel):
    name: str
    email: str
    password: str


class LoginRequest(BaseModel):
    email: str
    password: str


class GoogleAuthRequest(BaseModel):
    credential: str


class RefreshRequest(BaseModel):
    refresh_token: str | None = None


class ForgotPasswordRequest(BaseModel):
    email: str


class ResetPasswordRequest(BaseModel):
    token: str
    new_password: str


class VerifyEmailRequest(BaseModel):
    token: str


class MfaCodeRequest(BaseModel):
    code: str


class MfaVerifyLoginRequest(BaseModel):
    challenge_token: str
    code: str


class MfaDisableRequest(BaseModel):
    password: str
    code: str


class UpdateProfileRequest(BaseModel):
    name: str | None = None
    avatar_url: str | None = None
    preferences: dict | None = None


class AuthResponse(BaseModel):
    access_token: str = ""
    refresh_token: str = ""
    token_type: str = "bearer"
    mfa_required: bool = False
    mfa_challenge_token: str | None = None
    user: dict | None = None


def _set_auth_cookies(response: Response, access_token: str, refresh_token: str) -> None:
    """Set first-party HttpOnly session cookies plus JS-readable CSRF double-submit cookie."""
    secure = bool(env_config.IS_STRICT)
    csrf_token = _secrets.token_urlsafe(24)
    response.set_cookie(
        key=ACCESS_COOKIE_NAME,
        value=access_token,
        httponly=True,
        secure=secure,
        samesite="lax",
        max_age=ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        path="/",
    )
    response.set_cookie(
        key=REFRESH_COOKIE_NAME,
        value=refresh_token,
        httponly=True,
        secure=secure,
        samesite="lax",
        max_age=REFRESH_TOKEN_EXPIRE_DAYS * 86400,
        path="/",
    )
    response.set_cookie(
        key=CSRF_COOKIE_NAME,
        value=csrf_token,
        httponly=False,
        secure=secure,
        samesite="lax",
        max_age=REFRESH_TOKEN_EXPIRE_DAYS * 86400,
        path="/",
    )


def _clear_auth_cookies(response: Response) -> None:
    for name in (ACCESS_COOKIE_NAME, REFRESH_COOKIE_NAME, CSRF_COOKIE_NAME):
        response.delete_cookie(key=name, path="/")


def _queue_verification_email(background_tasks: BackgroundTasks, user: User) -> str:
    from engines.alert_engine import send_smtp_email_sync

    verify_token = create_access_token(
        user.user_id,
        user.email,
        "verify_email",
        user.name,
        expires_minutes=24 * 60,
    )
    frontend_url = os.getenv("FRONTEND_URL", "https://www.velyrion.com").rstrip("/")
    verify_link = f"{frontend_url}/verify-email?token={verify_token}"
    background_tasks.add_task(
        send_smtp_email_sync,
        user.email,
        "Verify your VELYRION email",
        f"Hello {user.name},\n\nClick the link below within 24 hours to verify your email address:\n{verify_link}\n\nIf you did not create an account, you can ignore this message.",
    )
    return verify_token


async def _user_to_dict(user: User, db: AsyncSession = None) -> dict:
    data = {
        "user_id": user.user_id,
        "email": user.email,
        "name": user.name,
        "avatar_url": user.avatar_url or "",
        "role": user.role.value if hasattr(user.role, "value") else str(user.role),
        "email_verified": bool(user.email_verified),
        "mfa_enabled": bool(getattr(user, "mfa_enabled", False)),
        "created_at": user.created_at.isoformat() if user.created_at else "",
        "org": None,
    }
    if db:
        from routers.user_scope import get_user_membership

        membership = await get_user_membership(user, db)
        if membership:
            org = await db.get(Organization, membership.org_id)
            if org:
                data["org"] = {
                    "org_id": org.org_id,
                    "name": org.name,
                    "slug": org.slug,
                    "plan": org.plan,
                    "role": membership.role.value if hasattr(membership.role, "value") else str(membership.role),
                }
    data["preferences"] = user.preferences or {}
    return data


def _create_tokens(user: User) -> tuple[str, str, datetime]:
    role = user.role.value if hasattr(user.role, "value") else str(user.role)
    access = create_access_token(user.user_id, user.email, role, user.name)
    refresh, expires = create_refresh_token(user.user_id)
    return access, refresh, expires


# ── Signup ───────────────────────────────────────────────────────────────────

@router.post("/signup", response_model=AuthResponse)
async def signup(
    req: SignupRequest,
    response: Response,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
):
    """Register a new user with email and password, create personal org, and queue verification email."""
    if len(req.password) < 8:
        raise HTTPException(400, "Password must be at least 8 characters")
    if not req.name.strip():
        raise HTTPException(400, "Name is required")

    existing = await db.execute(select(User).where(User.email == req.email.lower()))
    if existing.scalar_one_or_none():
        raise HTTPException(409, "Email already registered. Try logging in instead.")

    user = User(
        email=req.email.lower().strip(),
        name=req.name.strip(),
        password_hash=hash_password(req.password),
        role=UserRole.VIEWER,
        email_verified=False,
    )
    db.add(user)
    await db.flush()

    slug = re.sub(r"[^a-z0-9-]", "", req.name.strip().lower().replace(" ", "-"))[:48] or "my-org"
    slug = f"{slug}-{_secrets.token_hex(3)}"
    org = Organization(
        name=f"{req.name.strip()}'s Organization",
        slug=slug,
        created_by=user.user_id,
    )
    db.add(org)
    await db.flush()

    db.add(OrgMembership(
        org_id=org.org_id,
        user_id=user.user_id,
        role=OrgRole.SUPER_ADMIN,
    ))

    access, refresh, expires = _create_tokens(user)
    db.add(RefreshToken(user_id=user.user_id, token=refresh, expires_at=expires))

    await db.commit()
    _set_auth_cookies(response, access, refresh)
    _queue_verification_email(background_tasks, user)
    logger.info(f"New user registered: {user.email} ({user.user_id}) + org '{org.name}'")

    return AuthResponse(
        access_token=access,
        refresh_token=refresh,
        user=await _user_to_dict(user, db),
    )


# ── Login (with optional MFA challenge) ──────────────────────────────────────

@router.post("/login", response_model=AuthResponse)
async def login(
    req: LoginRequest,
    response: Response,
    db: AsyncSession = Depends(get_db),
):
    """Login with email and password. Returns MFA challenge token if TOTP MFA is enabled."""
    result = await db.execute(select(User).where(User.email == req.email.lower()))
    user = result.scalar_one_or_none()

    password_ok = verify_password_constant_time(req.password, user.password_hash if user else None)
    if not user or not user.password_hash or not password_ok:
        raise HTTPException(401, "Invalid email or password")
    if getattr(user, "is_suspended", False):
        reason = getattr(user, "suspended_reason", "") or "Contact platform support."
        raise HTTPException(403, f"Account suspended. {reason}")
    if os.getenv("REQUIRE_EMAIL_VERIFIED", "").lower() == "true" and not user.email_verified:
        raise HTTPException(403, "Email address not verified. Check your inbox for the verification link.")

    if getattr(user, "mfa_enabled", False) and getattr(user, "mfa_secret_encrypted", None):
        challenge = create_access_token(user.user_id, user.email, "mfa_challenge", user.name, expires_minutes=5)
        return AuthResponse(mfa_required=True, mfa_challenge_token=challenge)

    user.last_login = datetime.utcnow()
    access, refresh, expires = _create_tokens(user)
    db.add(RefreshToken(user_id=user.user_id, token=refresh, expires_at=expires))
    await db.commit()

    _set_auth_cookies(response, access, refresh)
    logger.info(f"User logged in: {user.email}")

    return AuthResponse(
        access_token=access,
        refresh_token=refresh,
        user=await _user_to_dict(user, db),
    )


# ── MFA / TOTP Endpoints ─────────────────────────────────────────────────────

@router.post("/mfa/setup")
async def mfa_setup(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    """Generate a new encrypted TOTP secret and otpauth:// URI (does not enable MFA until verified)."""
    if getattr(user, "mfa_enabled", False):
        raise HTTPException(400, "MFA is already enabled on this account")
    secret = generate_totp_secret()
    user.mfa_secret_encrypted = encrypt_mfa_secret(secret)
    await db.commit()
    return {
        "secret": secret,
        "otpauth_uri": build_otpauth_uri(secret, user.email),
    }


@router.post("/mfa/enable")
async def mfa_enable(
    req: MfaCodeRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Verify a 6-digit authenticator code, enable MFA, and return 8 one-time backup codes."""
    if not getattr(user, "mfa_secret_encrypted", None):
        raise HTTPException(400, "Run /api/auth/mfa/setup first")
    secret = decrypt_mfa_secret(user.mfa_secret_encrypted)
    if not verify_totp(secret, req.code):
        raise HTTPException(400, "Invalid authenticator code")
    plain_codes, hashed_codes = generate_backup_codes(8)
    user.mfa_enabled = True
    user.mfa_backup_codes = hashed_codes
    await db.commit()
    logger.info(f"MFA enabled for {user.email}")
    return {"message": "MFA enabled successfully", "backup_codes": plain_codes}


@router.post("/mfa/verify", response_model=AuthResponse)
async def mfa_verify_login(
    req: MfaVerifyLoginRequest,
    response: Response,
    db: AsyncSession = Depends(get_db),
):
    """Complete login by verifying a 6-digit TOTP code or single-use backup code."""
    try:
        payload = decode_token(req.challenge_token)
        if payload.get("role") != "mfa_challenge":
            raise HTTPException(401, "Invalid MFA challenge token")
    except Exception:
        raise HTTPException(401, "Invalid or expired MFA challenge token")

    user = await db.get(User, payload.get("sub"))
    if not user or not getattr(user, "mfa_enabled", False) or not getattr(user, "mfa_secret_encrypted", None):
        raise HTTPException(401, "MFA verification failed")
    if getattr(user, "is_suspended", False):
        reason = getattr(user, "suspended_reason", "") or "Contact platform support."
        raise HTTPException(403, f"Account suspended. {reason}")

    secret = decrypt_mfa_secret(user.mfa_secret_encrypted)
    ok = verify_totp(secret, req.code)
    if not ok:
        backup_ok, remaining = consume_backup_code(list(user.mfa_backup_codes or []), req.code)
        if not backup_ok:
            raise HTTPException(401, "Invalid MFA or backup code")
        user.mfa_backup_codes = remaining

    user.last_login = datetime.utcnow()
    access, refresh, expires = _create_tokens(user)
    db.add(RefreshToken(user_id=user.user_id, token=refresh, expires_at=expires))
    await db.commit()

    _set_auth_cookies(response, access, refresh)
    return AuthResponse(
        access_token=access,
        refresh_token=refresh,
        user=await _user_to_dict(user, db),
    )


@router.post("/mfa/disable")
async def mfa_disable(
    req: MfaDisableRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Disable MFA after confirming password (for password users) and current TOTP or backup code."""
    if not getattr(user, "mfa_enabled", False) or not getattr(user, "mfa_secret_encrypted", None):
        raise HTTPException(400, "MFA is not enabled")
    if user.password_hash:
        if not verify_password_constant_time(req.password, user.password_hash):
            raise HTTPException(401, "Invalid password")
    secret = decrypt_mfa_secret(user.mfa_secret_encrypted)
    ok = verify_totp(secret, req.code)
    if not ok:
        backup_ok, _ = consume_backup_code(list(user.mfa_backup_codes or []), req.code)
        if not backup_ok:
            raise HTTPException(401, "Invalid authenticator or backup code")

    user.mfa_enabled = False
    user.mfa_secret_encrypted = None
    user.mfa_backup_codes = []
    await db.commit()
    logger.info(f"MFA disabled for {user.email}")
    return {"message": "MFA disabled"}


# ── Email Verification ───────────────────────────────────────────────────────

@router.post("/send-verification")
async def send_verification(
    background_tasks: BackgroundTasks,
    user: User = Depends(get_current_user),
):
    """Resend a 24-hour email verification link asynchronously."""
    if user.email_verified:
        return {"message": "Email is already verified."}
    _queue_verification_email(background_tasks, user)
    return {"message": "Verification email queued."}


@router.post("/verify-email")
async def verify_email(req: VerifyEmailRequest, db: AsyncSession = Depends(get_db)):
    """Verify a user's email address using a signed 24-hour verification token."""
    try:
        payload = decode_token(req.token)
        if payload.get("role") != "verify_email":
            raise HTTPException(400, "Invalid verification token")
    except Exception:
        raise HTTPException(400, "Invalid or expired verification token")

    user = await db.get(User, payload.get("sub"))
    if not user:
        raise HTTPException(400, "Invalid verification token")

    user.email_verified = True
    await db.commit()
    logger.info(f"Email verified for {user.email}")
    return {"message": "Email verified successfully."}


# ── Google OAuth ─────────────────────────────────────────────────────────────

@router.post("/google", response_model=AuthResponse)
async def google_auth(
    req: GoogleAuthRequest,
    response: Response,
    db: AsyncSession = Depends(get_db),
):
    """Authenticate with a Google ID token (from Sign In With Google)."""
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(10.0, connect=5.0)) as client:
            r = await client.get(f"https://oauth2.googleapis.com/tokeninfo?id_token={req.credential}")
            if r.status_code != 200:
                logger.error(f"Google tokeninfo returned {r.status_code}: {r.text[:200]}")
                raise HTTPException(401, "Invalid Google token")
            google_data = r.json()
    except httpx.HTTPError as e:
        logger.error(f"Google tokeninfo HTTP error: {e}")
        raise HTTPException(401, "Failed to verify Google token")
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Google tokeninfo unexpected error: {e}")
        raise HTTPException(500, f"Token verification failed: {type(e).__name__}")

    try:
        google_id = google_data.get("sub")
        email = google_data.get("email", "").lower().strip()
        name = google_data.get("name") or google_data.get("given_name") or email.split("@")[0]
        picture = google_data.get("picture", "")

        if not email:
            raise HTTPException(400, "Google account has no email")
        if not google_id:
            raise HTTPException(400, "Google token missing user ID (sub)")

        token_aud = google_data.get("aud", "")
        if GOOGLE_CLIENT_ID and token_aud != GOOGLE_CLIENT_ID:
            logger.warning(f"Google token audience mismatch: {token_aud} != {GOOGLE_CLIENT_ID}")
            raise HTTPException(401, "Google token was not issued for this application")
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Google data extraction error: {e}")
        raise HTTPException(500, f"Data extraction failed: {type(e).__name__}")

    try:
        user = None
        if google_id:
            user = (await db.execute(select(User).where(User.google_id == google_id))).scalar_one_or_none()
        if not user:
            user = (await db.execute(select(User).where(User.email == email))).scalar_one_or_none()

        if user:
            if getattr(user, "is_suspended", False):
                reason = getattr(user, "suspended_reason", "") or "Contact platform support."
                raise HTTPException(403, f"Account suspended. {reason}")
            if not user.google_id:
                user.google_id = google_id
            if picture:
                user.avatar_url = picture
            user.email_verified = True
            user.last_login = datetime.utcnow()
        else:
            user = User(
                user_id=str(uuid.uuid4()),
                email=email,
                name=name,
                google_id=google_id,
                avatar_url=picture,
                role=UserRole.VIEWER,
                email_verified=True,
            )
            db.add(user)
            await db.flush()

        access, refresh, expires = _create_tokens(user)
        db.add(RefreshToken(user_id=user.user_id, token=refresh, expires_at=expires))
        await db.commit()

        _set_auth_cookies(response, access, refresh)
        logger.info(f"Google login: {user.email}")

        return AuthResponse(
            access_token=access,
            refresh_token=refresh,
            user=await _user_to_dict(user, db),
        )
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Google auth DB error: {type(e).__name__}: {e}")
        await db.rollback()
        raise HTTPException(500, f"Database error: {type(e).__name__}: {str(e)[:100]}")


# ── Token Refresh ────────────────────────────────────────────────────────────

@router.post("/refresh", response_model=AuthResponse)
async def refresh_token(
    request: Request,
    response: Response,
    req: RefreshRequest | None = None,
    db: AsyncSession = Depends(get_db),
):
    """Exchange a valid refresh token (JSON body or HttpOnly cookie) for rotated access + refresh tokens."""
    raw_refresh = (req.refresh_token if req and req.refresh_token else None) or request.cookies.get(REFRESH_COOKIE_NAME)
    if not raw_refresh:
        raise HTTPException(401, "Refresh token required")

    try:
        payload = decode_token(raw_refresh)
        if payload.get("type") != "refresh":
            raise HTTPException(401, "Invalid token type")
    except Exception:
        raise HTTPException(401, "Invalid or expired refresh token")

    user_id = payload.get("sub")
    stored_token = (
        await db.execute(
            select(RefreshToken).where(
                RefreshToken.token == raw_refresh,
                RefreshToken.revoked == False,
            )
        )
    ).scalar_one_or_none()
    if not stored_token:
        raise HTTPException(401, "Refresh token revoked or not found")

    stored_token.revoked = True
    user = await db.get(User, user_id)
    if not user:
        raise HTTPException(401, "User not found")
    if getattr(user, "is_suspended", False):
        await db.commit()
        _clear_auth_cookies(response)
        reason = getattr(user, "suspended_reason", "") or "Contact platform support."
        raise HTTPException(403, f"Account suspended. {reason}")

    access, refresh, expires = _create_tokens(user)
    db.add(RefreshToken(user_id=user.user_id, token=refresh, expires_at=expires))
    await db.commit()

    _set_auth_cookies(response, access, refresh)
    return AuthResponse(
        access_token=access,
        refresh_token=refresh,
        user=await _user_to_dict(user, db),
    )


# ── Short-Lived WebSocket Ticket ─────────────────────────────────────────────

@router.get("/ws-token")
async def get_ws_ticket(user: User = Depends(get_current_user)):
    """Mint a 60-second access token for WebSocket auth without exposing long-lived JWTs to localStorage."""
    role = user.role.value if hasattr(user.role, "value") else str(user.role)
    ticket = create_access_token(user.user_id, user.email, role, user.name, expires_minutes=1)
    return {"token": ticket, "expires_in": 60}


# ── Logout ───────────────────────────────────────────────────────────────────

@router.post("/logout")
async def logout(
    request: Request,
    response: Response,
    req: RefreshRequest | None = None,
    db: AsyncSession = Depends(get_db),
):
    """Revoke refresh token (body or cookie) and clear all session cookies."""
    raw_refresh = (req.refresh_token if req and req.refresh_token else None) or request.cookies.get(REFRESH_COOKIE_NAME)
    if raw_refresh:
        token = (await db.execute(select(RefreshToken).where(RefreshToken.token == raw_refresh))).scalar_one_or_none()
        if token:
            token.revoked = True
            await db.commit()
    _clear_auth_cookies(response)
    return {"message": "Logged out successfully"}


# ── Get / Update Current User ────────────────────────────────────────────────

@router.get("/me")
async def get_me(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    return await _user_to_dict(user, db)


@router.put("/me")
async def update_profile(
    req: UpdateProfileRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    if req.name is not None:
        user.name = req.name.strip()
    if req.avatar_url is not None:
        user.avatar_url = req.avatar_url
    if req.preferences is not None:
        merged = dict(user.preferences or {})
        merged.update(req.preferences)
        user.preferences = merged
    await db.commit()
    return await _user_to_dict(user, db)


# ── Forgot / Reset Password ──────────────────────────────────────────────────

@router.post("/forgot-password")
async def forgot_password(
    req: ForgotPasswordRequest,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
):
    """Generate a 15-minute reset token and dispatch email asynchronously to prevent timing enumeration."""
    result = await db.execute(select(User).where(User.email == req.email.lower()))
    user = result.scalar_one_or_none()

    if user and user.password_hash:
        from engines.alert_engine import send_smtp_email_sync

        reset_token = create_access_token(user.user_id, user.email, "reset", user.name, expires_minutes=15)
        frontend_url = os.getenv("FRONTEND_URL", "https://www.velyrion.com").rstrip("/")
        reset_link = f"{frontend_url}/reset-password?token={reset_token}"

        background_tasks.add_task(
            send_smtp_email_sync,
            user.email,
            "Reset your VELYRION password",
            f"Hello {user.name},\n\nUse the link below within 15 minutes to reset your password:\n{reset_link}\n\nIf you did not request this, you can safely ignore this email.",
        )
        logger.info(f"Password reset token queued for {user.email}")

    return {"message": "If that email exists, a reset link has been sent."}


@router.post("/reset-password")
async def reset_password(req: ResetPasswordRequest, db: AsyncSession = Depends(get_db)):
    try:
        payload = decode_token(req.token)
        if payload.get("role") != "reset":
            raise HTTPException(400, "Invalid reset token")
    except Exception:
        raise HTTPException(400, "Invalid or expired reset token")

    user = await db.get(User, payload.get("sub"))
    if not user:
        raise HTTPException(400, "Invalid reset token")
    if len(req.new_password) < 8:
        raise HTTPException(400, "Password must be at least 8 characters")

    user.password_hash = hash_password(req.new_password)
    await db.commit()
    logger.info(f"Password reset completed for {user.email}")
    return {"message": "Password reset successfully. You can now login."}
