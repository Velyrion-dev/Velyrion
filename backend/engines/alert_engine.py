"""Alert Engine — persists alerts to DB and dispatches configured webhook/email channels."""

import os
import asyncio
import logging
import smtplib
from email.message import EmailMessage
from sqlalchemy.ext.asyncio import AsyncSession
from models import Agent, Alert, AlertType, RiskLevel

logger = logging.getLogger("velyrion.alerts")


def send_smtp_email_sync(to_email: str, subject: str, body: str) -> bool:
    """Send an email via SMTP if SMTP_HOST is configured. Returns True if sent."""
    host = os.getenv("SMTP_HOST", "").strip()
    if not host or not to_email:
        return False

    port = int(os.getenv("SMTP_PORT", "587"))
    user = os.getenv("SMTP_USER", "").strip()
    password = os.getenv("SMTP_PASS", "").strip()
    sender = os.getenv("SMTP_FROM", user or "noreply@velyrion.com")

    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = sender
    msg["To"] = to_email
    msg.set_content(body)

    try:
        with smtplib.SMTP(host, port, timeout=10) as server:
            server.starttls()
            if user and password:
                server.login(user, password)
            server.send_message(msg)
        logger.info(f"Email delivered to {to_email}: {subject}")
        return True
    except Exception as exc:
        logger.warning(f"SMTP delivery failed for {to_email}: {exc}")
        return False


async def _dispatch_external_notifications(
    event_type: str,
    agent_id: str,
    agent_name: str,
    description: str,
    severity: str,
    action_taken: str,
    org_id: str | None,
) -> None:
    """Background task: fire matching persisted webhooks and optional SMTP alert email."""
    try:
        from routers.webhooks import dispatch_webhooks
        await dispatch_webhooks(
            event_type=event_type,
            agent_id=agent_id,
            agent_name=agent_name,
            description=description,
            severity=severity,
            action_taken=action_taken,
            org_id=org_id,
        )
    except Exception as exc:
        logger.warning(f"Webhook background dispatch error: {exc}")

    alert_to = os.getenv("ALERT_EMAIL_TO", "").strip()
    if alert_to and severity in ("CRITICAL", "HIGH"):
        await asyncio.to_thread(
            send_smtp_email_sync,
            alert_to,
            f"[VELYRION {severity}] {event_type} — {agent_name}",
            f"Agent: {agent_name} ({agent_id})\nSeverity: {severity}\nAction: {action_taken}\n\n{description}",
        )


async def dispatch_alert(
    db: AsyncSession,
    alert_type: AlertType,
    agent_id: str,
    event_description: str,
    risk_level: RiskLevel,
    action_taken: str,
    human_action_required: str = "",
    channel: str = "DASHBOARD",
) -> Alert:
    """Persist alert in DB and fire external webhook/email notifications asynchronously."""
    alert = Alert(
        alert_type=alert_type,
        agent_id=agent_id,
        event_description=event_description,
        risk_level=risk_level,
        action_taken=action_taken,
        human_action_required=human_action_required,
        channel=channel,
        delivered=True,
    )

    db.add(alert)
    await db.flush()

    agent = await db.get(Agent, agent_id)
    agent_name = agent.agent_name if agent else agent_id
    org_id = agent.org_id if agent else None
    event_type_str = alert_type.value if hasattr(alert_type, "value") else str(alert_type)
    severity_str = risk_level.value if hasattr(risk_level, "value") else str(risk_level)

    try:
        asyncio.create_task(
            _dispatch_external_notifications(
                event_type=event_type_str,
                agent_id=agent_id,
                agent_name=agent_name,
                description=event_description,
                severity=severity_str,
                action_taken=action_taken,
                org_id=org_id,
            )
        )
    except RuntimeError:
        pass  # No running event loop in sync test edge cases

    return alert
