"""Structured JSON logging with request-id correlation and SSRF-safe webhook alerting."""

import asyncio
import contextvars
import json
import logging
import os
import sys
import time
from datetime import datetime, timezone
from typing import Any

import env_config

request_id_ctx: contextvars.ContextVar[str] = contextvars.ContextVar("request_id", default="-")
request_method_ctx: contextvars.ContextVar[str] = contextvars.ContextVar("request_method", default="")
request_path_ctx: contextvars.ContextVar[str] = contextvars.ContextVar("request_path", default="")
client_ip_ctx: contextvars.ContextVar[str] = contextvars.ContextVar("client_ip", default="")


class JsonLogFormatter(logging.Formatter):
    """Single-line JSON log formatter safe for Render/Datadog/Loki ingestion."""

    def format(self, record: logging.LogRecord) -> str:
        payload: dict[str, Any] = {
            "ts": datetime.fromtimestamp(record.created, tz=timezone.utc).isoformat(),
            "level": record.levelname,
            "logger": record.name,
            "env": env_config.ENV_NAME,
            "request_id": getattr(record, "request_id", None) or request_id_ctx.get(),
            "message": record.getMessage(),
        }
        for key in ("method", "path", "status", "duration_ms", "client_ip", "event"):
            val = getattr(record, key, None)
            if val is not None:
                payload[key] = val
        if not payload.get("method"):
            m = request_method_ctx.get()
            if m:
                payload["method"] = m
        if not payload.get("path"):
            p = request_path_ctx.get()
            if p:
                payload["path"] = p
        if not payload.get("client_ip"):
            ip = client_ip_ctx.get()
            if ip:
                payload["client_ip"] = ip
        if record.exc_info:
            payload["exception"] = self.formatException(record.exc_info)
        return json.dumps(payload, ensure_ascii=False)


def configure_logging() -> None:
    """Configure root logging as structured JSON (default in prod/uat) or readable text."""
    log_level = os.getenv("LOG_LEVEL", "INFO").upper()
    log_format = os.getenv("LOG_FORMAT", "json" if env_config.IS_STRICT else "text").lower()

    root = logging.getLogger()
    root.setLevel(getattr(logging, log_level, logging.INFO))
    handler = logging.StreamHandler(sys.stdout)
    if log_format == "json":
        handler.setFormatter(JsonLogFormatter())
    else:
        handler.setFormatter(
            logging.Formatter(
                "%(asctime)s | %(levelname)-8s | %(name)s | %(message)s",
                datefmt="%Y-%m-%d %H:%M:%S",
            )
        )
    root.handlers = [handler]


class AlertNotifier:
    """
    Lightweight, rate-limited error alerting hook.
    Sends 5xx / critical operational alerts to `ALERT_WEBHOOK_URL` (Slack/PagerDuty/generic JSON)
    through the SSRF-guarded `engines.url_guard.safe_post` helper.
    """

    def __init__(self, cooldown_seconds: int = 300) -> None:
        self.cooldown_seconds = cooldown_seconds
        self._last_sent: dict[str, float] = {}

    def _should_send(self, fingerprint: str) -> bool:
        now = time.monotonic()
        last = self._last_sent.get(fingerprint)
        if last is not None and (now - last) < self.cooldown_seconds:
            return False
        self._last_sent[fingerprint] = now
        if len(self._last_sent) > 512:
            cutoff = now - self.cooldown_seconds
            self._last_sent = {k: v for k, v in self._last_sent.items() if v >= cutoff}
        return True

    def reset(self) -> None:
        self._last_sent.clear()

    async def send_alert(
        self,
        *,
        title: str,
        detail: str,
        fingerprint: str,
        severity: str = "ERROR",
        metadata: dict[str, Any] | None = None,
    ) -> bool:
        webhook_url = os.getenv("ALERT_WEBHOOK_URL", "").strip()
        if not webhook_url:
            return False
        if not self._should_send(fingerprint):
            return False

        from engines.url_guard import safe_post

        payload = {
            "text": f"[{env_config.ENV_NAME.upper()}][{severity}] {title}: {detail[:500]}",
            "env": env_config.ENV_NAME,
            "severity": severity,
            "title": title,
            "detail": detail[:1000],
            "fingerprint": fingerprint,
            "metadata": metadata or {},
            "ts": datetime.now(timezone.utc).isoformat(),
        }
        try:
            await safe_post(webhook_url, json=payload, timeout=5.0, label="ALERT_WEBHOOK_URL")
            return True
        except Exception as exc:
            logging.getLogger("velyrion.alerts").warning(
                "Alert webhook delivery failed", extra={"event": "alert_webhook_failed", "path": str(exc)[:120]}
            )
            return False

    def schedule_error_alert(
        self,
        *,
        request_id: str,
        method: str,
        path: str,
        error: str,
    ) -> None:
        if not os.getenv("ALERT_WEBHOOK_URL", "").strip():
            return
        fingerprint = f"5xx:{method}:{path}:{error.split(':')[0][:60]}"
        try:
            loop = asyncio.get_running_loop()
            loop.create_task(
                self.send_alert(
                    title=f"Unhandled 5xx on {method} {path}",
                    detail=error,
                    fingerprint=fingerprint,
                    severity="CRITICAL",
                    metadata={"request_id": request_id, "method": method, "path": path},
                )
            )
        except RuntimeError:
            pass


alert_notifier = AlertNotifier()
