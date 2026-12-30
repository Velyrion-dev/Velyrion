"""MFA / TOTP (RFC 6238) Engine — pure-Python HOTP/TOTP with Fernet at-rest encryption and hashed backup codes."""

import base64
import hashlib
import hmac
import os
import secrets
import struct
import time
from urllib.parse import quote

from cryptography.fernet import Fernet, InvalidToken


def _get_fernet() -> Fernet:
    # Derive deterministic 32-byte Fernet key from dedicated MFA_ENCRYPTION_KEY or JWT_SECRET
    key_material = (os.getenv("MFA_ENCRYPTION_KEY") or os.getenv("JWT_SECRET") or "velyrion-dev-mfa-fallback").encode("utf-8")
    digest = hashlib.sha256(b"velyrion-mfa-fernet-v1:" + key_material).digest()
    return Fernet(base64.urlsafe_b64encode(digest))


def encrypt_mfa_secret(secret_b32: str) -> str:
    """Encrypt a base32 TOTP secret before storing in the database."""
    return _get_fernet().encrypt(secret_b32.encode("utf-8")).decode("ascii")


def decrypt_mfa_secret(encrypted: str) -> str:
    """Decrypt a stored base32 TOTP secret."""
    try:
        return _get_fernet().decrypt(encrypted.encode("ascii")).decode("utf-8")
    except InvalidToken as exc:
        raise ValueError("Unable to decrypt MFA secret (key rotated or corrupted)") from exc


def generate_totp_secret() -> str:
    """Generate a 160-bit RFC 4648 base32 TOTP secret (compatible with Google Authenticator, 1Password, Authy)."""
    return base64.b32encode(secrets.token_bytes(20)).decode("ascii").rstrip("=")


def build_otpauth_uri(secret_b32: str, email: str, issuer: str = "VELYRION") -> str:
    label = quote(f"{issuer}:{email}")
    return f"otpauth://totp/{label}?secret={secret_b32}&issuer={quote(issuer)}&algorithm=SHA1&digits=6&period=30"


def _hotp(secret_b32: str, counter: int, digits: int = 6) -> str:
    padded = secret_b32.upper() + "=" * (-len(secret_b32) % 8)
    key = base64.b32decode(padded, casefold=True)
    msg = struct.pack(">Q", counter)
    digest = hmac.new(key, msg, hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    code_int = (struct.unpack(">I", digest[offset:offset + 4])[0] & 0x7FFFFFFF) % (10 ** digits)
    return str(code_int).zfill(digits)


def current_totp_code(secret_b32: str, period: int = 30) -> str:
    return _hotp(secret_b32, int(time.time()) // period)


def verify_totp(secret_b32: str, code: str, *, period: int = 30, window: int = 1) -> bool:
    """Constant-time RFC 6238 TOTP check allowing +/- `window` 30-second steps for clock skew."""
    clean = "".join(ch for ch in (code or "") if ch.isdigit())
    if len(clean) != 6:
        return False
    step = int(time.time()) // period
    matched = False
    for delta in range(-window, window + 1):
        expected = _hotp(secret_b32, step + delta)
        if hmac.compare_digest(clean, expected):
            matched = True
    return matched


def hash_backup_code(code: str) -> str:
    normalized = code.strip().upper().replace("-", "")
    return hashlib.sha256(b"velyrion-mfa-backup:" + normalized.encode("utf-8")).hexdigest()


def generate_backup_codes(count: int = 8) -> tuple[list[str], list[str]]:
    """Return (plaintext_codes_for_user, sha256_hashes_for_db)."""
    plain: list[str] = []
    hashed: list[str] = []
    for _ in range(count):
        raw = secrets.token_hex(4).upper()
        formatted = f"{raw[:4]}-{raw[4:]}"
        plain.append(formatted)
        hashed.append(hash_backup_code(formatted))
    return plain, hashed


def consume_backup_code(stored_hashes: list[str] | None, code: str) -> tuple[bool, list[str]]:
    """Verify & remove a single-use backup code in constant time across all stored hashes."""
    if not stored_hashes or not code:
        return False, list(stored_hashes or [])
    candidate = hash_backup_code(code)
    matched_idx: int | None = None
    for idx, h in enumerate(stored_hashes):
        if hmac.compare_digest(candidate, str(h)):
            matched_idx = idx
    if matched_idx is None:
        return False, list(stored_hashes)
    remaining = [h for i, h in enumerate(stored_hashes) if i != matched_idx]
    return True, remaining
