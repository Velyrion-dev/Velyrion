"""Cryptographic Decision Receipts — Ed25519 JWS signing & public JWKS verification."""

import base64
import hashlib
import json
import os
import time
from typing import Any

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import (
    Ed25519PrivateKey,
    Ed25519PublicKey,
)


def _b64u_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64u_decode(data: str) -> bytes:
    pad = "=" * (-len(data) % 4)
    return base64.urlsafe_b64decode(data + pad)


def _load_or_init_signing_key() -> tuple[Ed25519PrivateKey, str]:
    pem_env = os.getenv("VELYRION_SIGNING_PRIVATE_PEM", "").strip()
    if pem_env:
        pem_bytes = pem_env.replace("\\n", "\n").encode("utf-8")
        priv = serialization.load_pem_private_key(pem_bytes, password=None)
        if not isinstance(priv, Ed25519PrivateKey):
            raise ValueError("VELYRION_SIGNING_PRIVATE_PEM must be an Ed25519 key")
    else:
        # Derive deterministic process key from JWT_SECRET (stable across workers sharing secret)
        seed_material = (os.getenv("JWT_SECRET", "") or "velyrion-dev-ed25519-fallback").encode("utf-8")
        seed = hashlib.sha256(b"velyrion-ed25519-v1:" + seed_material).digest()
        priv = Ed25519PrivateKey.from_private_bytes(seed)

    pub_raw = priv.public_key().public_bytes(
        encoding=serialization.Encoding.Raw,
        format=serialization.PublicFormat.Raw,
    )
    kid = "velyrion-" + hashlib.sha256(pub_raw).hexdigest()[:12]
    return priv, kid


_PRIVATE_KEY, _KEY_ID = _load_or_init_signing_key()


def get_public_jwk() -> dict[str, Any]:
    """Return RFC 8037 OKP Ed25519 public JWK for offline receipt verification."""
    pub_raw = _PRIVATE_KEY.public_key().public_bytes(
        encoding=serialization.Encoding.Raw,
        format=serialization.PublicFormat.Raw,
    )
    return {
        "kty": "OKP",
        "crv": "Ed25519",
        "alg": "EdDSA",
        "use": "sig",
        "kid": _KEY_ID,
        "x": _b64u_encode(pub_raw),
    }


def get_public_jwks() -> dict[str, Any]:
    return {"keys": [get_public_jwk()]}


def sign_decision_receipt(claims: dict[str, Any], ttl_seconds: int = 3600) -> str:
    """Create a compact JWS (EdDSA / Ed25519) enforcement receipt verifiable without DB access."""
    now = int(time.time())
    header = {"alg": "EdDSA", "typ": "velyrion-receipt+jwt", "kid": _KEY_ID}
    body = {
        "iss": "https://velyrion.com",
        "iat": now,
        "exp": now + ttl_seconds,
        **claims,
    }
    signing_input = (
        _b64u_encode(json.dumps(header, separators=(",", ":"), sort_keys=True).encode("utf-8"))
        + "."
        + _b64u_encode(json.dumps(body, separators=(",", ":"), sort_keys=True).encode("utf-8"))
    )
    sig = _PRIVATE_KEY.sign(signing_input.encode("ascii"))
    return f"{signing_input}.{_b64u_encode(sig)}"


def verify_decision_receipt(token: str, public_jwk: dict[str, Any] | None = None) -> dict[str, Any]:
    """Verify a compact Ed25519 JWS decision receipt offline."""
    parts = token.split(".")
    if len(parts) != 3:
        raise ValueError("Invalid JWS format")
    hdr_b64, pay_b64, sig_b64 = parts
    header = json.loads(_b64u_decode(hdr_b64))
    if header.get("alg") != "EdDSA":
        raise ValueError("Unsupported JWS alg")

    if public_jwk:
        pub = Ed25519PublicKey.from_public_bytes(_b64u_decode(public_jwk["x"]))
    else:
        pub = _PRIVATE_KEY.public_key()

    pub.verify(_b64u_decode(sig_b64), f"{hdr_b64}.{pay_b64}".encode("ascii"))
    payload = json.loads(_b64u_decode(pay_b64))
    if payload.get("exp") and int(time.time()) > int(payload["exp"]):
        raise ValueError("Decision receipt expired")
    return payload
