"""Stripe Billing Router — Checkout, Billing Portal, and signed Webhook processing.

Zero fake upgrades: when `STRIPE_SECRET_KEY` / price IDs / `STRIPE_WEBHOOK_SECRET` are unset,
checkout/portal/webhook fail closed with HTTP 503 while `/api/billing/status` returns `configured: false`.
"""

import hashlib
import hmac
import json
import logging
import os
import time
from typing import Literal

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from auth import get_current_user
from database import get_db
from models import Agent, OrgMembership, OrgRole, Organization, User
from routers.user_scope import get_user_org, require_admin_access

router = APIRouter(prefix="/api/billing", tags=["billing"])
logger = logging.getLogger("velyrion.billing")

STRIPE_API_BASE = "https://api.stripe.com/v1"
WEBHOOK_TOLERANCE_SECONDS = 300

PLAN_LIMITS: dict[str, dict[str, int]] = {
    "free": {"max_agents": 10, "max_members": 5},
    "pro": {"max_agents": 50, "max_members": 25},
    "enterprise": {"max_agents": 500, "max_members": 250},
}


def _stripe_secret_key() -> str:
    return os.getenv("STRIPE_SECRET_KEY", "").strip()


def _stripe_webhook_secret() -> str:
    return os.getenv("STRIPE_WEBHOOK_SECRET", "").strip()


def _price_map() -> dict[str, str]:
    prices: dict[str, str] = {}
    pro = os.getenv("STRIPE_PRICE_PRO", "").strip()
    ent = os.getenv("STRIPE_PRICE_ENTERPRISE", "").strip()
    if pro:
        prices["pro"] = pro
    if ent:
        prices["enterprise"] = ent
    return prices


def _frontend_base_url() -> str:
    return os.getenv("FRONTEND_URL", "https://www.velyrion.com").rstrip("/")


def verify_stripe_signature(
    raw_body: bytes,
    sig_header: str,
    webhook_secret: str,
    *,
    now_ts: int | None = None,
    tolerance_seconds: int = WEBHOOK_TOLERANCE_SECONDS,
) -> None:
    """Verify Stripe `t=...,v1=...` HMAC-SHA256 webhook signature with replay protection."""
    if not sig_header:
        raise HTTPException(400, "Missing Stripe-Signature header")

    timestamp_str = ""
    v1_signatures: list[str] = []
    for part in sig_header.split(","):
        if "=" not in part:
            continue
        k, v = part.strip().split("=", 1)
        if k == "t":
            timestamp_str = v.strip()
        elif k == "v1":
            v1_signatures.append(v.strip())

    if not timestamp_str or not v1_signatures:
        raise HTTPException(400, "Malformed Stripe-Signature header")

    try:
        timestamp = int(timestamp_str)
    except ValueError:
        raise HTTPException(400, "Invalid Stripe-Signature timestamp")

    current_ts = int(time.time()) if now_ts is None else now_ts
    if abs(current_ts - timestamp) > tolerance_seconds:
        raise HTTPException(400, "Stripe-Signature timestamp outside tolerance window")

    signed_payload = f"{timestamp}.".encode("utf-8") + raw_body
    expected = hmac.new(
        webhook_secret.encode("utf-8"),
        signed_payload,
        hashlib.sha256,
    ).hexdigest()

    if not any(hmac.compare_digest(expected, sig) for sig in v1_signatures):
        raise HTTPException(400, "Invalid Stripe-Signature")


def _plan_from_price_id(price_id: str | None) -> str | None:
    if not price_id:
        return None
    for plan_name, configured_price in _price_map().items():
        if configured_price == price_id:
            return plan_name
    return None


def _apply_plan(org: Organization, plan_name: str, billing_status: str) -> None:
    limits = PLAN_LIMITS.get(plan_name, PLAN_LIMITS["free"])
    org.plan = plan_name if plan_name in PLAN_LIMITS else "free"
    org.max_agents = limits["max_agents"]
    org.max_members = limits["max_members"]
    org.billing_status = billing_status


class CheckoutRequest(BaseModel):
    plan: Literal["pro", "enterprise"]


@router.get("/status")
async def get_billing_status(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    org = await get_user_org(user, db)
    if not org:
        raise HTTPException(404, "You don't belong to any organization")

    member_count = (
        await db.execute(select(func.count(OrgMembership.membership_id)).where(OrgMembership.org_id == org.org_id))
    ).scalar() or 0
    agent_count = (
        await db.execute(select(func.count(Agent.agent_id)).where(Agent.org_id == org.org_id))
    ).scalar() or 0

    secret = _stripe_secret_key()
    prices = _price_map()
    return {
        "configured": bool(secret and prices),
        "webhook_configured": bool(_stripe_webhook_secret()),
        "plan": org.plan,
        "billing_status": getattr(org, "billing_status", "none") or "none",
        "max_agents": org.max_agents,
        "max_members": org.max_members,
        "agent_count": agent_count,
        "member_count": member_count,
        "has_customer": bool(getattr(org, "stripe_customer_id", None)),
        "prices_configured": {
            "pro": "pro" in prices,
            "enterprise": "enterprise" in prices,
        },
        "plans": PLAN_LIMITS,
    }


@router.post("/checkout")
async def create_checkout_session(
    body: CheckoutRequest,
    user: User = Depends(require_admin_access),
    db: AsyncSession = Depends(get_db),
):
    secret = _stripe_secret_key()
    price_id = _price_map().get(body.plan)
    if not secret or not price_id:
        raise HTTPException(
            503,
            "Stripe billing is not configured yet. Set STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET, and STRIPE_PRICE_* env vars.",
        )

    org = await get_user_org(user, db)
    if not org:
        raise HTTPException(404, "Organization not found")

    base_url = _frontend_base_url()
    form_data: dict[str, str] = {
        "mode": "subscription",
        "success_url": f"{base_url}/settings?tab=billing&checkout=success",
        "cancel_url": f"{base_url}/settings?tab=billing&checkout=cancelled",
        "line_items[0][price]": price_id,
        "line_items[0][quantity]": "1",
        "client_reference_id": org.org_id,
        "metadata[org_id]": org.org_id,
        "metadata[plan]": body.plan,
        "subscription_data[metadata][org_id]": org.org_id,
        "subscription_data[metadata][plan]": body.plan,
    }
    if getattr(org, "stripe_customer_id", None):
        form_data["customer"] = org.stripe_customer_id
    else:
        form_data["customer_email"] = user.email

    async with httpx.AsyncClient(timeout=15.0) as client:
        resp = await client.post(
            f"{STRIPE_API_BASE}/checkout/sessions",
            data=form_data,
            headers={"Authorization": f"Bearer {secret}"},
        )
    if resp.status_code >= 400:
        logger.warning("Stripe checkout error: %s %s", resp.status_code, resp.text[:240])
        raise HTTPException(502, "Failed to create Stripe checkout session")

    data = resp.json()
    return {"checkout_url": data.get("url"), "session_id": data.get("id")}


@router.post("/portal")
async def create_portal_session(
    user: User = Depends(require_admin_access),
    db: AsyncSession = Depends(get_db),
):
    secret = _stripe_secret_key()
    if not secret:
        raise HTTPException(503, "Stripe billing is not configured yet.")

    org = await get_user_org(user, db)
    if not org:
        raise HTTPException(404, "Organization not found")

    customer_id = getattr(org, "stripe_customer_id", None)
    if not customer_id:
        raise HTTPException(400, "No active Stripe customer linked to this organization yet.")

    async with httpx.AsyncClient(timeout=15.0) as client:
        resp = await client.post(
            f"{STRIPE_API_BASE}/billing_portal/sessions",
            data={
                "customer": customer_id,
                "return_url": f"{_frontend_base_url()}/settings?tab=billing",
            },
            headers={"Authorization": f"Bearer {secret}"},
        )
    if resp.status_code >= 400:
        logger.warning("Stripe portal error: %s %s", resp.status_code, resp.text[:240])
        raise HTTPException(502, "Failed to create Stripe billing portal session")

    return {"portal_url": resp.json().get("url")}


@router.post("/webhook")
async def stripe_webhook(request: Request, db: AsyncSession = Depends(get_db)):
    webhook_secret = _stripe_webhook_secret()
    if not webhook_secret:
        raise HTTPException(503, "Stripe webhook secret is not configured.")

    raw_body = await request.body()
    sig_header = request.headers.get("stripe-signature", "")
    verify_stripe_signature(raw_body, sig_header, webhook_secret)

    try:
        event = json.loads(raw_body.decode("utf-8"))
    except Exception:
        raise HTTPException(400, "Invalid JSON webhook payload")

    event_type = event.get("type", "")
    obj = (event.get("data") or {}).get("object") or {}
    metadata = obj.get("metadata") or {}

    if event_type == "checkout.session.completed":
        org_id = metadata.get("org_id") or obj.get("client_reference_id")
        plan_name = metadata.get("plan")
        customer_id = obj.get("customer")
        subscription_id = obj.get("subscription")
        if org_id:
            org = await db.get(Organization, org_id)
            if org:
                if customer_id:
                    org.stripe_customer_id = str(customer_id)
                if subscription_id:
                    org.stripe_subscription_id = str(subscription_id)
                if plan_name in PLAN_LIMITS:
                    _apply_plan(org, plan_name, "active")
                else:
                    org.billing_status = "active"
                await db.commit()
                logger.info("Stripe checkout completed", extra={"event": "billing_checkout_completed"})

    elif event_type == "customer.subscription.updated":
        sub_id = obj.get("id")
        cust_id = obj.get("customer")
        org_id = metadata.get("org_id")
        org = None
        if org_id:
            org = await db.get(Organization, org_id)
        if not org and sub_id:
            org = (await db.execute(select(Organization).where(Organization.stripe_subscription_id == str(sub_id)))).scalar_one_or_none()
        if not org and cust_id:
            org = (await db.execute(select(Organization).where(Organization.stripe_customer_id == str(cust_id)))).scalar_one_or_none()
        if org:
            items = ((obj.get("items") or {}).get("data")) or []
            price_id = ((items[0].get("price") or {}).get("id")) if items else None
            mapped_plan = _plan_from_price_id(price_id) or metadata.get("plan")
            sub_status = str(obj.get("status", "active"))
            if sub_status in ("active", "trialing") and mapped_plan in PLAN_LIMITS:
                _apply_plan(org, mapped_plan, "active")
            elif sub_status in ("past_due", "unpaid"):
                org.billing_status = "past_due"
            elif sub_status in ("canceled", "incomplete_expired"):
                _apply_plan(org, "free", "canceled")
            if sub_id:
                org.stripe_subscription_id = str(sub_id)
            await db.commit()

    elif event_type == "customer.subscription.deleted":
        sub_id = obj.get("id")
        cust_id = obj.get("customer")
        org = None
        if sub_id:
            org = (await db.execute(select(Organization).where(Organization.stripe_subscription_id == str(sub_id)))).scalar_one_or_none()
        if not org and cust_id:
            org = (await db.execute(select(Organization).where(Organization.stripe_customer_id == str(cust_id)))).scalar_one_or_none()
        if org:
            _apply_plan(org, "free", "canceled")
            org.stripe_subscription_id = None
            await db.commit()

    elif event_type == "invoice.payment_failed":
        cust_id = obj.get("customer")
        if cust_id:
            org = (await db.execute(select(Organization).where(Organization.stripe_customer_id == str(cust_id)))).scalar_one_or_none()
            if org:
                org.billing_status = "past_due"
                await db.commit()

    return {"received": True, "type": event_type}
