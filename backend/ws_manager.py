"""WebSocket Connection Manager — org-scoped real-time event streaming with optional Redis Pub/Sub."""

import asyncio
import json
import logging
import os
from datetime import datetime, timezone
from fastapi import WebSocket

logger = logging.getLogger("velyrion.ws")

_REDIS_CHANNEL = "velyrion:ws_events"


class ConnectionManager:
    """Manages authenticated WebSocket connections isolated by organization/user."""

    def __init__(self):
        self.connections: dict[WebSocket, dict[str, str | None]] = {}
        self._event_count = 0
        self._redis_url = os.getenv("REDIS_URL", "").strip()
        self._redis_pub = None
        self._sub_task: asyncio.Task | None = None

    async def start_pubsub(self) -> None:
        """Start optional Redis Pub/Sub listener for multi-replica broadcasts."""
        if not self._redis_url or self._sub_task is not None:
            return
        try:
            import redis.asyncio as aioredis
            self._redis_pub = aioredis.from_url(self._redis_url, encoding="utf-8", decode_responses=True)
            sub_client = aioredis.from_url(self._redis_url, encoding="utf-8", decode_responses=True)
            pubsub = sub_client.pubsub()
            await pubsub.subscribe(_REDIS_CHANNEL)

            async def _listen():
                try:
                    async for item in pubsub.listen():
                        if item.get("type") != "message":
                            continue
                        payload = json.loads(item["data"])
                        await self._deliver_local(
                            payload["message"],
                            org_id=payload.get("org_id"),
                            owner_id=payload.get("owner_id"),
                        )
                except asyncio.CancelledError:
                    pass
                except Exception as exc:
                    logger.warning(f"Redis WS listener stopped: {exc}")
                finally:
                    await pubsub.unsubscribe(_REDIS_CHANNEL)
                    await sub_client.aclose()

            self._sub_task = asyncio.create_task(_listen())
            logger.info("WebSocket manager subscribed to Redis Pub/Sub")
        except Exception as exc:
            logger.warning(f"Redis Pub/Sub unavailable, using local WS broadcast: {exc}")
            self._redis_pub = None

    async def stop_pubsub(self) -> None:
        if self._sub_task is not None:
            self._sub_task.cancel()
            try:
                await self._sub_task
            except asyncio.CancelledError:
                pass
            self._sub_task = None
        if self._redis_pub is not None:
            await self._redis_pub.aclose()
            self._redis_pub = None

    async def _deliver_local(self, message: dict, org_id: str | None = None, owner_id: str | None = None) -> None:
        disconnected = []
        for connection, meta in list(self.connections.items()):
            if not self._can_receive(meta, org_id, owner_id):
                continue
            try:
                await connection.send_json(message)
            except Exception:
                disconnected.append(connection)
        for conn in disconnected:
            self.disconnect(conn)

    async def connect(
        self,
        websocket: WebSocket,
        user_id: str | None = None,
        org_id: str | None = None,
    ):
        await websocket.accept()
        self.connections[websocket] = {"user_id": user_id, "org_id": org_id}
        logger.info(
            f"WebSocket connected (org={org_id}) — {len(self.connections)} active"
        )

        await websocket.send_json({
            "type": "CONNECTED",
            "message": "VELYRION real-time stream active",
            "active_clients": len(self.connections),
            "timestamp": datetime.now(timezone.utc).isoformat(),
        })

    def disconnect(self, websocket: WebSocket):
        if websocket in self.connections:
            del self.connections[websocket]
        logger.info(f"WebSocket disconnected — {len(self.connections)} active")

    def _can_receive(
        self,
        meta: dict[str, str | None],
        org_id: str | None,
        owner_id: str | None,
    ) -> bool:
        if org_id:
            return meta.get("org_id") == org_id
        if owner_id:
            return meta.get("user_id") == owner_id
        return False

    async def broadcast(
        self,
        event_type: str,
        data: dict,
        org_id: str | None = None,
        owner_id: str | None = None,
    ):
        """Broadcast an event strictly to clients in the owning organization/user scope."""
        self._event_count += 1
        message = {
            "type": event_type,
            "sequence": self._event_count,
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "data": data,
        }

        if self._redis_pub is not None:
            try:
                await self._redis_pub.publish(
                    _REDIS_CHANNEL,
                    json.dumps({"message": message, "org_id": org_id, "owner_id": owner_id}),
                )
                return
            except Exception as exc:
                logger.warning(f"Redis publish failed (falling back to local): {exc}")
        await self._deliver_local(message, org_id=org_id, owner_id=owner_id)

    async def broadcast_event(
        self,
        audit_log,
        org_id: str | None = None,
        owner_id: str | None = None,
    ):
        """Broadcast a new audit log event."""
        await self.broadcast(
            "AUDIT_EVENT",
            {
                "event_id": audit_log.event_id,
                "agent_id": audit_log.agent_id,
                "agent_name": audit_log.agent_name,
                "task_description": audit_log.task_description,
                "tool_used": audit_log.tool_used,
                "risk_level": audit_log.risk_level.value if hasattr(audit_log.risk_level, "value") else str(audit_log.risk_level),
                "token_cost": audit_log.token_cost,
                "compute_cost_usd": audit_log.compute_cost_usd,
                "event_hash": (getattr(audit_log, "event_hash", "") or "")[:16],
            },
            org_id=org_id,
            owner_id=owner_id,
        )

    async def broadcast_violation(
        self,
        violation,
        org_id: str | None = None,
        owner_id: str | None = None,
    ):
        """Broadcast a new violation."""
        await self.broadcast(
            "VIOLATION",
            {
                "violation_id": violation.violation_id,
                "agent_id": violation.agent_id,
                "violation_type": violation.violation_type,
                "description": violation.description,
                "severity": violation.severity.value if hasattr(violation.severity, "value") else str(violation.severity),
                "action_taken": violation.action_taken,
            },
            org_id=org_id,
            owner_id=owner_id,
        )

    async def broadcast_anomaly(
        self,
        anomaly,
        org_id: str | None = None,
        owner_id: str | None = None,
    ):
        """Broadcast a new anomaly detection."""
        await self.broadcast(
            "ANOMALY",
            {
                "anomaly_id": anomaly.anomaly_id,
                "agent_id": anomaly.agent_id,
                "anomaly_type": anomaly.anomaly_type.value if hasattr(anomaly.anomaly_type, "value") else str(anomaly.anomaly_type),
                "description": anomaly.description,
                "risk_level": anomaly.risk_level.value if hasattr(anomaly.risk_level, "value") else str(anomaly.risk_level),
            },
            org_id=org_id,
            owner_id=owner_id,
        )

    async def broadcast_agent_locked(
        self,
        agent_id: str,
        agent_name: str,
        reason: str,
        org_id: str | None = None,
        owner_id: str | None = None,
    ):
        """Broadcast an agent lock event."""
        await self.broadcast(
            "AGENT_LOCKED",
            {
                "agent_id": agent_id,
                "agent_name": agent_name,
                "reason": reason,
                "severity": "CRITICAL",
            },
            org_id=org_id,
            owner_id=owner_id,
        )

    @property
    def client_count(self):
        return len(self.connections)


ws_manager = ConnectionManager()
