"""P2 Platform Tests — structured JSON logging, SSRF-safe alerting cooldown, Stripe billing signature & webhook state machine, and Alembic head."""

import asyncio
import hashlib
import hmac
import json
import logging
import os
import sys
import tempfile
import time
from pathlib import Path
from unittest.mock import AsyncMock, patch

_TMP_DIR = tempfile.mkdtemp(prefix="velyrion_p2_")
_TEST_DB = os.path.join(_TMP_DIR, "test_p2.db").replace("\\", "/")
os.environ.setdefault("DATABASE_URL", f"sqlite+aiosqlite:///{_TEST_DB}")
os.environ.setdefault("ENV", "production")
os.environ.setdefault("JWT_SECRET", "test-p2-secret-key-minimum-32-characters!!")

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import httpx  # noqa: E402
from alembic.config import Config  # noqa: E402
from alembic.script import ScriptDirectory  # noqa: E402
from fastapi import HTTPException  # noqa: E402

from database import async_session, init_db  # noqa: E402
from engines.observability import AlertNotifier, JsonLogFormatter, request_id_ctx  # noqa: E402
from main import app  # noqa: E402
from models import Organization  # noqa: E402
from routers.billing import verify_stripe_signature  # noqa: E402


def _sign_stripe_payload(raw_body: bytes, secret: str, ts: int) -> str:
    mac = hmac.new(secret.encode("utf-8"), f"{ts}.".encode("utf-8") + raw_body, hashlib.sha256).hexdigest()
    return f"t={ts},v1={mac}"


def test_alembic_head_includes_p2_billing():
    cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND_DIR / "migrations"))
    script = ScriptDirectory.from_config(cfg)
    assert script.get_heads() == ["0003_p2_billing"]


def test_json_log_formatter_emits_structured_fields():
    formatter = JsonLogFormatter()
    tok = request_id_ctx.set("req-1234")
    try:
        record = logging.LogRecord(
            name="velyrion",
            level=logging.INFO,
            pathname=__file__,
            lineno=1,
            msg="hello structured world",
            args=(),
            exc_info=None,
        )
        record.status = 200
        record.duration_ms = 14
        parsed = json.loads(formatter.format(record))
        assert parsed["request_id"] == "req-1234"
        assert parsed["level"] == "INFO"
        assert parsed["status"] == 200
        assert parsed["duration_ms"] == 14
        assert parsed["message"] == "hello structured world"
        assert "ts" in parsed and "env" in parsed
    finally:
        request_id_ctx.reset(tok)


def test_alert_notifier_cooldown_and_ssrf_guard():
    async def _run():
        notifier = AlertNotifier(cooldown_seconds=60)
        with patch.dict(os.environ, {"ALERT_WEBHOOK_URL": "https://hooks.example.com/ops"}), \
             patch("engines.url_guard.safe_post", new=AsyncMock()) as mock_post:
            sent1 = await notifier.send_alert(title="Boom", detail="err", fingerprint="fp1")
            sent2 = await notifier.send_alert(title="Boom", detail="err", fingerprint="fp1")
            assert sent1 is True
            assert sent2 is False  # deduplicated within cooldown
            assert mock_post.await_count == 1

        notifier.reset()
        # Localhost/metadata target is blocked by url_guard.safe_post and never raises unhandled
        with patch.dict(os.environ, {"ALERT_WEBHOOK_URL": "http://169.254.169.254/latest/meta-data/"}):
            blocked = await notifier.send_alert(title="SSRF", detail="blocked", fingerprint="fp2")
            assert blocked is False

    asyncio.run(_run())


def test_stripe_signature_verification():
    body = b'{"type":"checkout.session.completed"}'
    secret = "whsec_test_12345"
    now = int(time.time())
    sig = _sign_stripe_payload(body, secret, now)
    verify_stripe_signature(body, sig, secret, now_ts=now)

    # Expired timestamp rejected
    stale = _sign_stripe_payload(body, secret, now - 600)
    try:
        verify_stripe_signature(body, stale, secret, now_ts=now)
        raise AssertionError("Expected HTTPException for expired signature")
    except HTTPException as exc:
        assert exc.status_code == 400

    # Tampered payload rejected
    try:
        verify_stripe_signature(b'{"tampered":true}', sig, secret, now_ts=now)
        raise AssertionError("Expected HTTPException for bad signature")
    except HTTPException as exc:
        assert exc.status_code == 400


def test_billing_fail_closed_and_webhook_lifecycle():
    async def _run():
        await init_db()
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="https://test") as client:
            email = f"billing-{int(time.time() * 1000)}@example.com"
            r_up = await client.post("/api/auth/signup", json={
                "name": "Billing Owner",
                "email": email,
                "password": "StrongPassword123!",
            })
            assert r_up.status_code == 200, r_up.text
            headers = {"Authorization": f"Bearer {r_up.json()['access_token']}"}
            org_id = r_up.json()["user"]["org"]["org_id"]

            # 1. Unconfigured Stripe returns configured=False and checkout/webhook return 503 (zero fake upgrade)
            with patch.dict(os.environ, {"STRIPE_SECRET_KEY": "", "STRIPE_WEBHOOK_SECRET": "", "STRIPE_PRICE_PRO": ""}):
                st = await client.get("/api/billing/status", headers=headers)
                assert st.status_code == 200
                assert st.json()["configured"] is False
                assert st.json()["plan"] == "free"
                assert (await client.post("/api/billing/checkout", headers=headers, json={"plan": "pro"})).status_code == 503
                assert (await client.post("/api/billing/webhook", content=b"{}", headers={"stripe-signature": "t=1,v1=a"})).status_code == 503

            # 2. Signed webhook lifecycle upgrades org -> marks past_due -> downgrades on delete
            env_vars = {
                "STRIPE_SECRET_KEY": "sk_test_dummy",
                "STRIPE_WEBHOOK_SECRET": "whsec_test_lifecycle",
                "STRIPE_PRICE_PRO": "price_pro_test",
                "STRIPE_PRICE_ENTERPRISE": "price_ent_test",
            }
            now = int(time.time())
            with patch.dict(os.environ, env_vars):
                ev_checkout = json.dumps({
                    "type": "checkout.session.completed",
                    "data": {
                        "object": {
                            "customer": "cus_test_1",
                            "subscription": "sub_test_1",
                            "metadata": {"org_id": org_id, "plan": "pro"},
                        }
                    },
                }).encode("utf-8")
                sig_bad = await client.post("/api/billing/webhook", content=ev_checkout, headers={"stripe-signature": f"t={now},v1=deadbeef"})
                assert sig_bad.status_code == 400

                r_ok = await client.post(
                    "/api/billing/webhook",
                    content=ev_checkout,
                    headers={"stripe-signature": _sign_stripe_payload(ev_checkout, env_vars["STRIPE_WEBHOOK_SECRET"], now)},
                )
                assert r_ok.status_code == 200
                async with async_session() as db:
                    org = await db.get(Organization, org_id)
                    assert org.plan == "pro"
                    assert org.max_agents == 50
                    assert org.billing_status == "active"
                    assert org.stripe_customer_id == "cus_test_1"

                ev_fail = json.dumps({
                    "type": "invoice.payment_failed",
                    "data": {"object": {"customer": "cus_test_1"}},
                }).encode("utf-8")
                assert (
                    await client.post(
                        "/api/billing/webhook",
                        content=ev_fail,
                        headers={"stripe-signature": _sign_stripe_payload(ev_fail, env_vars["STRIPE_WEBHOOK_SECRET"], now)},
                    )
                ).status_code == 200
                async with async_session() as db:
                    assert (await db.get(Organization, org_id)).billing_status == "past_due"

                ev_del = json.dumps({
                    "type": "customer.subscription.deleted",
                    "data": {"object": {"id": "sub_test_1", "customer": "cus_test_1"}},
                }).encode("utf-8")
                assert (
                    await client.post(
                        "/api/billing/webhook",
                        content=ev_del,
                        headers={"stripe-signature": _sign_stripe_payload(ev_del, env_vars["STRIPE_WEBHOOK_SECRET"], now)},
                    )
                ).status_code == 200
                async with async_session() as db:
                    org = await db.get(Organization, org_id)
                    assert org.plan == "free"
                    assert org.max_agents == 10
                    assert org.billing_status == "canceled"

    asyncio.run(_run())
