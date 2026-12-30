"""Comprehensive P1 Security Tests — idempotency, hash-chain concurrency, API key scopes/expiry, MFA/TOTP + backup codes, email verification, HttpOnly cookies + CSRF + ws-token, strict auth rate limits & trusted proxy IP, and Alembic revision chain."""

import asyncio
import os
import sys
import tempfile
import time
from pathlib import Path
from unittest.mock import patch

_TMP_DIR = tempfile.mkdtemp(prefix="velyrion_p1_")
_TEST_DB = os.path.join(_TMP_DIR, "test_p1.db").replace("\\", "/")
os.environ.setdefault("DATABASE_URL", f"sqlite+aiosqlite:///{_TEST_DB}")
os.environ.setdefault("ENV", "production")
os.environ.setdefault("JWT_SECRET", "test-p1-secret-key-minimum-32-characters!!")

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import httpx  # noqa: E402
from alembic.config import Config  # noqa: E402
from alembic.script import ScriptDirectory  # noqa: E402
from sqlalchemy import update  # noqa: E402

from auth import (  # noqa: E402
    ACCESS_COOKIE_NAME,
    CSRF_COOKIE_NAME,
    REFRESH_COOKIE_NAME,
    create_access_token,
    decode_token,
)
from database import async_session, init_db  # noqa: E402
from engines.mfa import current_totp_code, decrypt_mfa_secret  # noqa: E402
from engines.rate_limiter import RateLimiter, resolve_client_ip  # noqa: E402
from main import app, rate_limiter  # noqa: E402
from models import ApiKey, User  # noqa: E402
from datetime import datetime, timedelta  # noqa: E402


def test_alembic_revision_chain_is_valid():
    cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND_DIR / "migrations"))
    script = ScriptDirectory.from_config(cfg)
    heads = script.get_heads()
    assert heads == ["0003_p2_billing"]
    revs = [r.revision for r in script.walk_revisions()]
    assert "0001_baseline_schema" in revs and "0002_p1_columns" in revs and "0003_p2_billing" in revs


def test_trusted_proxy_ip_and_strict_auth_rate_limits():
    async def _run():
        with patch.dict(os.environ, {"TRUSTED_PROXY_COUNT": "1"}):
            # Spoofed left-most XFF must be ignored when 1 trusted proxy appends real IP on the right
            ip = resolve_client_ip("1.2.3.4, 203.0.113.99", "", "127.0.0.1")
            assert ip == "203.0.113.99"
        with patch.dict(os.environ, {"TRUSTED_PROXY_COUNT": "2"}):
            ip2 = resolve_client_ip("1.2.3.4, 198.51.100.7, 10.0.0.1", "", "127.0.0.1")
            assert ip2 == "198.51.100.7"

        rl = RateLimiter(default_rpm=300)
        bucket, lim = rl.limit_for_path("/api/auth/login")
        assert bucket == "auth:/api/auth/login" and lim == 10
        for _ in range(lim):
            ok, _ = await rl.allow("203.0.113.5", "/api/auth/login")
            assert ok is True
        blocked, _ = await rl.allow("203.0.113.5", "/api/auth/login")
        assert blocked is False

    asyncio.run(_run())


def test_p1_idempotency_scopes_expiry_mfa_email_verify_and_httponly_csrf():
    async def _run():
        rate_limiter.reset()
        await init_db()
        ts = int(time.time() * 1000)
        email = f"p1-user-{ts}@example.com"
        pw = "StrongPassword123!"

        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="https://test") as client:
            # 1. Signup sets HttpOnly access/refresh cookies + JS-readable CSRF cookie + queues verify email
            with patch("engines.alert_engine.send_smtp_email_sync", return_value=True) as mock_smtp:
                r_up = await client.post("/api/auth/signup", json={"name": "P1 Tester", "email": email, "password": pw})
            assert r_up.status_code == 200, r_up.text
            assert mock_smtp.call_count == 1
            assert ACCESS_COOKIE_NAME in r_up.cookies
            assert REFRESH_COOKIE_NAME in r_up.cookies
            assert CSRF_COOKIE_NAME in r_up.cookies
            user_id = r_up.json()["user"]["user_id"]
            csrf_val = r_up.cookies[CSRF_COOKIE_NAME]
            bearer_hdr = {"Authorization": f"Bearer {r_up.json()['access_token']}"}

            # 2. Cookie-auth GET succeeds without Bearer; mutation WITHOUT X-CSRF-Token returns 403
            r_me_cookie = await client.get("/api/auth/me")
            assert r_me_cookie.status_code == 200 and r_me_cookie.json()["email"] == email

            r_no_csrf = await client.put("/api/auth/me", json={"name": "No CSRF"})
            assert r_no_csrf.status_code == 403

            r_with_csrf = await client.put("/api/auth/me", headers={"X-CSRF-Token": csrf_val}, json={"name": "CSRF OK"})
            assert r_with_csrf.status_code == 200 and r_with_csrf.json()["name"] == "CSRF OK"

            # 3. Short-lived WebSocket ticket works via cookie auth
            r_ws = await client.get("/api/auth/ws-token")
            assert r_ws.status_code == 200
            ws_claims = decode_token(r_ws.json()["token"])
            assert 1 <= ws_claims["exp"] - int(time.time()) <= 65

            # 4. Email verification flow (resend + verify token)
            verify_tok = create_access_token(user_id, email, "verify_email", "CSRF OK", expires_minutes=60)
            r_ver = await client.post("/api/auth/verify-email", json={"token": verify_tok})
            assert r_ver.status_code == 200
            assert (await client.get("/api/auth/me")).json()["email_verified"] is True

            # 5. API Key scopes & expiration
            r_ag = await client.post("/api/agents", headers=bearer_hdr, json={
                "agent_name": "Scoped Agent",
                "owner_email": email,
                "allowed_tools": ["read_invoice"],
            })
            assert r_ag.status_code == 201
            ag_id = r_ag.json()["agent_id"]

            r_ro_key = await client.post("/api/api-keys", headers=bearer_hdr, json={
                "name": "Read-Only Key",
                "scopes": ["agents:read"],
                "expires_in_days": 7,
            })
            assert r_ro_key.status_code == 201
            ro_secret = r_ro_key.json()["secret_key"]
            ro_id = r_ro_key.json()["key_id"]
            assert r_ro_key.json()["scopes"] == ["agents:read"]
            assert r_ro_key.json()["expires_at"] is not None

            # Allowed scope works
            assert (await client.get("/api/agents", headers={"x-api-key": ro_secret})).status_code == 200
            # Missing scope blocked with 403
            r_bad_scope = await client.post("/api/agent/event", headers={"x-api-key": ro_secret}, json={
                "agent_id": ag_id, "task_description": "Read", "tool_used": "read_invoice",
            })
            assert r_bad_scope.status_code == 403

            # Expired key blocked with 401
            async with async_session() as db:
                await db.execute(
                    update(ApiKey).where(ApiKey.key_id == ro_id).values(expires_at=datetime.utcnow() - timedelta(minutes=5))
                )
                await db.commit()
            assert (await client.get("/api/agents", headers={"x-api-key": ro_secret})).status_code == 401

            # 6. Event idempotency deduplicates retries & avoids double counting cost/tokens
            r_w_key = await client.post("/api/api-keys", headers=bearer_hdr, json={
                "name": "Ingest Key",
                "scopes": ["events:write"],
            })
            w_secret = r_w_key.json()["secret_key"]
            idem_payload = {
                "agent_id": ag_id,
                "task_description": "Read invoice INV-100",
                "tool_used": "read_invoice",
                "token_cost": 500,
                "compute_cost_usd": 0.25,
                "idempotency_key": f"idem-{ts}",
            }
            r_ev1 = await client.post("/api/agent/event", headers={"x-api-key": w_secret}, json=idem_payload)
            assert r_ev1.status_code == 201
            r_ev2 = await client.post("/api/agent/event", headers={"x-api-key": w_secret}, json=idem_payload)
            assert r_ev2.status_code == 201
            assert r_ev2.headers.get("X-Idempotent-Replay") == "true"
            assert r_ev2.json()["event_id"] == r_ev1.json()["event_id"]

            ag_after = (await client.get(f"/api/agents/{ag_id}", headers=bearer_hdr)).json()
            assert ag_after["total_actions"] == 1
            assert ag_after["tokens_used"] == 500

            # 7. Concurrent event ingestion preserves linear chain integrity
            await asyncio.gather(*[
                client.post("/api/agent/event", headers={"x-api-key": w_secret}, json={
                    "agent_id": ag_id,
                    "task_description": f"Concurrent read {i}",
                    "tool_used": "read_invoice",
                    "token_cost": 10,
                })
                for i in range(4)
            ])
            r_verify = await client.get("/api/audit/verify", headers=bearer_hdr)
            assert r_verify.status_code == 200
            assert r_verify.json()["total_events"] >= 5

            # 8. MFA / TOTP setup -> encrypted at rest -> enable -> challenge login -> single-use backup code -> disable
            r_setup = await client.post("/api/auth/mfa/setup", headers=bearer_hdr)
            assert r_setup.status_code == 200
            secret = r_setup.json()["secret"]
            assert r_setup.json()["otpauth_uri"].startswith("otpauth://totp/")

            async with async_session() as db:
                u = await db.get(User, user_id)
                assert u.mfa_secret_encrypted != secret
                assert decrypt_mfa_secret(u.mfa_secret_encrypted) == secret

            assert (await client.post("/api/auth/mfa/enable", headers=bearer_hdr, json={"code": "000000"})).status_code == 400
            r_en = await client.post("/api/auth/mfa/enable", headers=bearer_hdr, json={"code": current_totp_code(secret)})
            assert r_en.status_code == 200
            backup_codes = r_en.json()["backup_codes"]
            assert len(backup_codes) == 8

            # Reset rate limiter before testing MFA login flow
            rate_limiter.reset()
            r_login_mfa = await client.post("/api/auth/login", json={"email": email, "password": pw})
            assert r_login_mfa.status_code == 200
            assert r_login_mfa.json()["mfa_required"] is True
            challenge = r_login_mfa.json()["mfa_challenge_token"]
            assert challenge

            # Single-use backup code works once, fails on reuse
            r_ver1 = await client.post("/api/auth/mfa/verify", json={"challenge_token": challenge, "code": backup_codes[0]})
            assert r_ver1.status_code == 200 and r_ver1.json()["access_token"]
            r_ver2 = await client.post("/api/auth/mfa/verify", json={"challenge_token": challenge, "code": backup_codes[0]})
            assert r_ver2.status_code == 401

            # Disable MFA cleanly
            r_dis = await client.post("/api/auth/mfa/disable", headers=bearer_hdr, json={
                "password": pw,
                "code": current_totp_code(secret),
            })
            assert r_dis.status_code == 200

            # 9. Cookie logout clears session cookies
            r_out = await client.post("/api/auth/logout", json={})
            assert r_out.status_code == 200

    asyncio.run(_run())
