"""Webhook & Alerting Router — DB-persisted, org-scoped Slack, PagerDuty, and custom webhook integrations."""

import asyncio
import logging
import ipaddress
from urllib.parse import urlparse
import socket
import httpx
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from database import get_db, async_session
from models import Alert, User, WebhookEndpoint
from pydantic import BaseModel
from auth import get_current_user
from routers.user_scope import (
    get_user_org_id,
    get_user_agent_ids,
    require_admin_access,
    require_operator_access,
)

logger = logging.getLogger("velyrion.webhooks")

router = APIRouter(prefix="/api/webhooks", tags=["webhooks"])


# ── SSRF Protection ──────────────────────────────────────────────────────

_BLOCKED_NETWORKS = [
    ipaddress.ip_network("10.0.0.0/8"),
    ipaddress.ip_network("172.16.0.0/12"),
    ipaddress.ip_network("192.168.0.0/16"),
    ipaddress.ip_network("169.254.0.0/16"),  # AWS metadata
    ipaddress.ip_network("127.0.0.0/8"),
    ipaddress.ip_network("0.0.0.0/8"),
    ipaddress.ip_network("::1/128"),
    ipaddress.ip_network("fc00::/7"),
    ipaddress.ip_network("fe80::/10"),
]


def _validate_webhook_url(url: str) -> None:
    """Validate webhook URL to prevent SSRF attacks."""
    parsed = urlparse(url)
    if parsed.scheme not in ("https", "http"):
        raise HTTPException(400, "Webhook URL must use http or https")
    if not parsed.hostname:
        raise HTTPException(400, "Invalid webhook URL")

    try:
        resolved = socket.getaddrinfo(parsed.hostname, None)
        for _, _, _, _, addr in resolved:
            ip = ipaddress.ip_address(addr[0])
            for network in _BLOCKED_NETWORKS:
                if ip in network:
                    raise HTTPException(400, "Webhook URL points to blocked private network")
    except socket.gaierror:
        raise HTTPException(400, "Cannot resolve webhook URL hostname")
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(400, "Invalid webhook URL")


class WebhookConfig(BaseModel):
    name: str
    url: str
    channel: str = "custom"  # slack, email, pagerduty, custom
    events: list[str] = ["VIOLATION", "INCIDENT", "ANOMALY", "HITL_REQUIRED", "RESOLUTION"]
    severity_filter: list[str] = ["CRITICAL", "HIGH", "MEDIUM", "LOW"]
    enabled: bool = True
    headers: dict[str, str] = {}
    slack_channel: str = ""


class WebhookConfigResponse(BaseModel):
    id: int
    name: str
    url: str
    channel: str
    events: list[str]
    severity_filter: list[str]
    enabled: bool
    deliveries: int
    failures: int


class WebhookTestResult(BaseModel):
    success: bool
    status_code: int | None = None
    message: str


def _to_response(wh: WebhookEndpoint) -> WebhookConfigResponse:
    return WebhookConfigResponse(
        id=wh.webhook_id,
        name=wh.name,
        url=wh.url,
        channel=wh.channel,
        events=list(wh.events or []),
        severity_filter=list(wh.severity_filter or []),
        enabled=wh.enabled,
        deliveries=wh.deliveries,
        failures=wh.failures,
    )


async def _get_org_webhook(webhook_id: int, user: User, db: AsyncSession) -> WebhookEndpoint:
    org_id = await get_user_org_id(user, db)
    wh = await db.get(WebhookEndpoint, webhook_id)
    if not wh:
        raise HTTPException(404, "Webhook not found")
    if org_id and wh.org_id != org_id:
        raise HTTPException(404, "Webhook not found")
    if not org_id and wh.created_by != user.user_id:
        raise HTTPException(404, "Webhook not found")
    return wh


# ── CRUD Endpoints ──────────────────────────────────────────────────────

@router.get("", response_model=list[WebhookConfigResponse])
async def list_webhooks(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """List configured webhooks for the user's organization."""
    org_id = await get_user_org_id(user, db)
    if org_id:
        stmt = select(WebhookEndpoint).where(WebhookEndpoint.org_id == org_id).order_by(WebhookEndpoint.created_at.desc())
    else:
        stmt = select(WebhookEndpoint).where(WebhookEndpoint.created_by == user.user_id).order_by(WebhookEndpoint.created_at.desc())
    rows = (await db.execute(stmt)).scalars().all()
    return [_to_response(wh) for wh in rows]


@router.post("", status_code=201, response_model=WebhookConfigResponse)
async def create_webhook(
    config: WebhookConfig,
    user: User = Depends(require_admin_access),
    db: AsyncSession = Depends(get_db),
):
    """Register a new persistent webhook endpoint (Admin only)."""
    _validate_webhook_url(config.url)
    org_id = await get_user_org_id(user, db)
    wh = WebhookEndpoint(
        org_id=org_id,
        created_by=user.user_id,
        name=config.name,
        url=config.url,
        channel=config.channel,
        events=config.events,
        severity_filter=config.severity_filter,
        headers=config.headers,
        enabled=config.enabled,
    )
    db.add(wh)
    await db.commit()
    await db.refresh(wh)
    logger.info(f"Webhook registered: {config.name} -> {config.url} (org={org_id})")
    return _to_response(wh)


@router.put("/{webhook_id}", response_model=WebhookConfigResponse)
async def update_webhook(
    webhook_id: int,
    config: WebhookConfig,
    user: User = Depends(require_admin_access),
    db: AsyncSession = Depends(get_db),
):
    """Update a webhook configuration (Admin only)."""
    _validate_webhook_url(config.url)
    wh = await _get_org_webhook(webhook_id, user, db)
    wh.name = config.name
    wh.url = config.url
    wh.channel = config.channel
    wh.events = config.events
    wh.severity_filter = config.severity_filter
    wh.headers = config.headers
    wh.enabled = config.enabled
    await db.commit()
    await db.refresh(wh)
    return _to_response(wh)


@router.delete("/{webhook_id}")
async def delete_webhook(
    webhook_id: int,
    user: User = Depends(require_admin_access),
    db: AsyncSession = Depends(get_db),
):
    """Delete a webhook (Admin only)."""
    wh = await _get_org_webhook(webhook_id, user, db)
    name = wh.name
    await db.delete(wh)
    await db.commit()
    return {"message": f"Webhook '{name}' deleted"}


@router.post("/{webhook_id}/toggle")
async def toggle_webhook(
    webhook_id: int,
    user: User = Depends(require_admin_access),
    db: AsyncSession = Depends(get_db),
):
    """Enable/disable a webhook (Admin only)."""
    wh = await _get_org_webhook(webhook_id, user, db)
    wh.enabled = not wh.enabled
    await db.commit()
    status = "enabled" if wh.enabled else "disabled"
    return {"message": f"Webhook {status}", "enabled": wh.enabled}


# ── Test a webhook ──────────────────────────────────────────────────────

@router.post("/{webhook_id}/test", response_model=WebhookTestResult)
async def test_webhook(
    webhook_id: int,
    user: User = Depends(require_operator_access),
    db: AsyncSession = Depends(get_db),
):
    """Send a test payload to verify webhook connectivity."""
    wh = await _get_org_webhook(webhook_id, user, db)
    test_payload = _build_payload(
        channel=wh.channel,
        event_type="TEST",
        agent_id="test-agent",
        agent_name="Test Agent",
        description="VELYRION webhook connectivity verification — integration active.",
        severity="LOW",
        action_taken="TEST_DELIVERY",
    )

    try:
        async with httpx.AsyncClient(timeout=10) as client:
            r = await client.post(
                wh.url,
                json=test_payload,
                headers=wh.headers or {},
            )
        success = 200 <= r.status_code < 300
        if success:
            wh.deliveries += 1
        else:
            wh.failures += 1
        await db.commit()
        return WebhookTestResult(
            success=success,
            status_code=r.status_code,
            message="Test delivered successfully!" if success else f"Webhook returned {r.status_code}",
        )
    except httpx.TimeoutException:
        wh.failures += 1
        await db.commit()
        return WebhookTestResult(success=False, message="Webhook timed out (10s)")
    except Exception as e:
        wh.failures += 1
        await db.commit()
        return WebhookTestResult(success=False, message=f"Connection error: {str(e)}")


# ── Dispatch to all matching webhooks ───────────────────────────────────

async def dispatch_webhooks(
    event_type: str,
    agent_id: str,
    agent_name: str,
    description: str,
    severity: str,
    action_taken: str,
    org_id: str | None = None,
):
    """Fire persisted webhooks matching org_id, event_type, and severity."""
    async with async_session() as db:
        stmt = select(WebhookEndpoint).where(WebhookEndpoint.enabled == True)
        if org_id:
            stmt = stmt.where(WebhookEndpoint.org_id == org_id)
        candidates = (await db.execute(stmt)).scalars().all()

        matching = []
        for wh in candidates:
            events_list = wh.events or []
            sev_list = wh.severity_filter or []
            if event_type in events_list and severity in sev_list:
                matching.append(wh)

        if not matching:
            return

        results = await asyncio.gather(
            *[
                _send_webhook(wh, event_type, agent_id, agent_name, description, severity, action_taken)
                for wh in matching
            ],
            return_exceptions=True,
        )

        for wh, ok in zip(matching, results):
            if ok is True:
                wh.deliveries += 1
            else:
                wh.failures += 1
        await db.commit()


async def _send_webhook(
    wh: WebhookEndpoint,
    event_type: str,
    agent_id: str,
    agent_name: str,
    description: str,
    severity: str,
    action_taken: str,
) -> bool:
    """Send a single webhook delivery."""
    payload = _build_payload(
        channel=wh.channel,
        event_type=event_type,
        agent_id=agent_id,
        agent_name=agent_name,
        description=description,
        severity=severity,
        action_taken=action_taken,
    )

    try:
        async with httpx.AsyncClient(timeout=10) as client:
            r = await client.post(
                wh.url,
                json=payload,
                headers=wh.headers or {},
            )
        if 200 <= r.status_code < 300:
            logger.info(f"Webhook '{wh.name}' delivered: {event_type} [{severity}]")
            return True
        logger.warning(f"Webhook '{wh.name}' failed: HTTP {r.status_code}")
        return False
    except Exception as e:
        logger.error(f"Webhook '{wh.name}' error: {e}")
        return False


def _build_payload(
    channel: str, event_type: str, agent_id: str, agent_name: str,
    description: str, severity: str, action_taken: str,
) -> dict:
    """Build the webhook payload based on channel type."""
    from datetime import datetime, timezone

    base = {
        "source": "VELYRION",
        "event_type": event_type,
        "agent_id": agent_id,
        "agent_name": agent_name,
        "description": description,
        "severity": severity,
        "action_taken": action_taken,
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }

    if channel == "slack":
        return {
            "text": f"[{severity}] *VELYRION Alert* — {event_type}",
            "blocks": [
                {
                    "type": "header",
                    "text": {"type": "plain_text", "text": f"[{severity}] VELYRION: {event_type}", "emoji": False},
                },
                {
                    "type": "section",
                    "fields": [
                        {"type": "mrkdwn", "text": f"*Agent:*\n{agent_name} (`{agent_id}`)"},
                        {"type": "mrkdwn", "text": f"*Severity:*\n{severity}"},
                        {"type": "mrkdwn", "text": f"*Action:*\n{action_taken}"},
                        {"type": "mrkdwn", "text": f"*Time:*\n{base['timestamp'][:19]}"},
                    ],
                },
                {
                    "type": "section",
                    "text": {"type": "mrkdwn", "text": f"*Details:*\n{description}"},
                },
                {
                    "type": "actions",
                    "elements": [
                        {
                            "type": "button",
                            "text": {"type": "plain_text", "text": "View Dashboard"},
                            "url": "https://velyrion.com/dashboard",
                        },
                    ],
                },
            ],
        }

    if channel == "pagerduty":
        pd_severity = {"CRITICAL": "critical", "HIGH": "error", "MEDIUM": "warning", "LOW": "info"}.get(severity, "info")
        return {
            "routing_key": "",
            "event_action": "trigger",
            "payload": {
                "summary": f"VELYRION: {event_type} — {agent_name} ({severity})",
                "source": "velyrion",
                "severity": pd_severity,
                "custom_details": base,
            },
        }

    return base


# ── Get recent webhook deliveries from alerts table ─────────────────────

@router.get("/deliveries")
async def get_deliveries(limit: int = 50, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    """Get recent alert deliveries scoped to the user's accessible agents."""
    agent_ids = await get_user_agent_ids(user, db)
    if not agent_ids:
        return []
    stmt = (
        select(Alert)
        .where(Alert.agent_id.in_(agent_ids))
        .order_by(Alert.timestamp.desc())
        .limit(limit)
    )
    alerts = (await db.execute(stmt)).scalars().all()

    return [
        {
            "alert_id": a.alert_id,
            "type": a.alert_type.value if hasattr(a.alert_type, "value") else str(a.alert_type),
            "agent_id": a.agent_id,
            "description": a.event_description,
            "severity": a.risk_level.value if hasattr(a.risk_level, "value") else str(a.risk_level),
            "channel": a.channel,
            "delivered": a.delivered,
            "timestamp": a.timestamp.isoformat(),
        }
        for a in alerts
    ]
