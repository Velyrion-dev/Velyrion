"""Replay & Forensics Router — timeline view of agent actions for investigation."""

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import JSONResponse
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func
from database import get_db
from models import AuditLog, Agent, Violation, Anomaly, User
from pydantic import BaseModel
from datetime import datetime
from auth import get_current_user
from routers.user_scope import get_user_agent_ids
import logging, traceback

logger = logging.getLogger("velyrion.replay")

router = APIRouter(prefix="/api/replay", tags=["replay"])


class TimelineEvent(BaseModel):
    event_id: str
    timestamp: datetime
    agent_id: str
    agent_name: str
    task_description: str
    tool_used: str
    input_data: str
    output_data: str
    confidence_score: float
    duration_ms: int
    token_cost: int
    compute_cost_usd: float
    risk_level: str
    human_in_loop: bool

    class Config:
        from_attributes = True


class AgentSession(BaseModel):
    agent_id: str
    agent_name: str
    total_events: int
    total_tokens: int
    total_cost_usd: float
    avg_confidence: float
    risk_breakdown: dict[str, int]
    first_event: datetime
    last_event: datetime


class ReplayResponse(BaseModel):
    session: AgentSession
    timeline: list[TimelineEvent]
    violations: list[dict]
    anomalies: list[dict]


# ── Get full agent replay ────────────────────────────────────────────────

@router.get("/{agent_id}")
async def get_agent_replay(
    agent_id: str,
    limit: int = 500,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """
    Get a complete forensic replay of an agent's activity.
    Shows every action in chronological order with full details.
    """
    try:
        agent_ids = await get_user_agent_ids(user, db)
        agent = await db.get(Agent, agent_id)
        if not agent or agent.agent_id not in agent_ids:
            raise HTTPException(404, f"Agent '{agent_id}' not found")

        # Get all events for this agent
        stmt = (
            select(AuditLog)
            .where(AuditLog.agent_id == agent_id)
            .order_by(AuditLog.timestamp.asc())
            .limit(limit)
        )
        result = await db.execute(stmt)
        events = result.scalars().all()

        # Get violations
        v_stmt = (
            select(Violation)
            .where(Violation.agent_id == agent_id)
            .order_by(Violation.timestamp.desc())
            .limit(50)
        )
        v_result = await db.execute(v_stmt)
        violations = [
            {
                "violation_id": v.violation_id,
                "type": v.violation_type,
                "description": v.description,
                "severity": v.severity.value if hasattr(v.severity, 'value') else str(v.severity),
                "action_taken": v.action_taken,
                "resolved": bool(v.resolved),
                "created_at": v.timestamp.isoformat(),
            }
            for v in v_result.scalars().all()
        ]

        # Get anomalies
        a_stmt = (
            select(Anomaly)
            .where(Anomaly.agent_id == agent_id)
            .order_by(Anomaly.timestamp.desc())
            .limit(50)
        )
        a_result = await db.execute(a_stmt)
        anomalies = [
            {
                "anomaly_id": a.anomaly_id,
                "type": a.anomaly_type.value if hasattr(a.anomaly_type, 'value') else str(a.anomaly_type),
                "description": a.description,
                "risk_level": a.risk_level.value if hasattr(a.risk_level, 'value') else str(a.risk_level),
                "detected_at": a.timestamp.isoformat(),
            }
            for a in a_result.scalars().all()
        ]

        if not events:
            return {
                "session": {
                    "agent_id": agent_id,
                    "agent_name": agent.agent_name,
                    "total_events": 0,
                    "total_tokens": 0,
                    "total_cost_usd": 0.0,
                    "avg_confidence": 0.0,
                    "risk_breakdown": {},
                    "first_event": None,
                    "last_event": None,
                },
                "timeline": [],
                "violations": violations,
                "anomalies": anomalies,
                "empty_reason": f"No governed audit events have been recorded for '{agent.agent_name}' yet.",
            }

        # Build timeline safely (metadata-only events may omit input_data / output_data)
        timeline = [
            TimelineEvent(
                event_id=str(e.event_id),
                timestamp=e.timestamp,
                agent_id=e.agent_id,
                agent_name=e.agent_name or agent.agent_name,
                task_description=e.task_description or "",
                tool_used=e.tool_used or "",
                input_data=e.input_data or "",
                output_data=e.output_data or "",
                confidence_score=float(e.confidence_score or 0.0),
                duration_ms=int(e.duration_ms or 0),
                token_cost=int(e.token_cost or 0),
                compute_cost_usd=float(e.compute_cost_usd or 0.0),
                risk_level=e.risk_level.value if hasattr(e.risk_level, "value") else str(e.risk_level),
                human_in_loop=bool(e.human_in_loop),
            )
            for e in events
        ]

        # Calculate session stats
        total_tokens = sum(t.token_cost for t in timeline)
        total_cost = sum(t.compute_cost_usd for t in timeline)
        avg_conf = sum(t.confidence_score for t in timeline) / len(timeline)
        risk_breakdown: dict[str, int] = {}
        for t in timeline:
            risk_breakdown[t.risk_level] = risk_breakdown.get(t.risk_level, 0) + 1

        session = AgentSession(
            agent_id=agent_id,
            agent_name=agent.agent_name,
            total_events=len(timeline),
            total_tokens=total_tokens,
            total_cost_usd=round(total_cost, 4),
            avg_confidence=round(avg_conf, 3),
            risk_breakdown=risk_breakdown,
            first_event=timeline[0].timestamp,
            last_event=timeline[-1].timestamp,
        )

        return {
            "session": session.model_dump(),
            "timeline": [t.model_dump() for t in timeline],
            "violations": violations,
            "anomalies": anomalies,
            "empty_reason": None,
        }

    except HTTPException:
        raise
    except Exception as ex:
        logger.error(f"Replay error for {agent_id}: {ex}")
        logger.error(traceback.format_exc())
        return JSONResponse(
            status_code=500,
            content={"detail": f"Replay error: {str(ex)}"},
        )


# ── Compare two agents side-by-side ──────────────────────────────────────

@router.get("/compare/{agent_a}/{agent_b}")
async def compare_agents(
    agent_a: str,
    agent_b: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Compare two agents' behavior side-by-side within the user's scope."""
    allowed_ids = await get_user_agent_ids(user, db)
    stats = {}
    for aid in [agent_a, agent_b]:
        agent = await db.get(Agent, aid)
        if not agent or agent.agent_id not in allowed_ids:
            raise HTTPException(404, f"Agent '{aid}' not found")

        stmt = select(AuditLog).where(AuditLog.agent_id == aid)
        result = await db.execute(stmt)
        events = result.scalars().all()

        v_stmt = select(func.count(Violation.violation_id)).where(Violation.agent_id == aid)
        v_count = (await db.execute(v_stmt)).scalar() or 0
        health_score = max(0, min(100, 100 - v_count * 5))

        stats[aid] = {
            "agent_name": agent.agent_name,
            "status": agent.status.value if hasattr(agent.status, "value") else str(agent.status),
            "total_events": len(events),
            "total_tokens": sum(e.token_cost for e in events),
            "total_cost_usd": round(sum(e.compute_cost_usd for e in events), 4),
            "avg_confidence": round(sum(e.confidence_score for e in events) / max(len(events), 1), 3),
            "violations": v_count,
            "health_score": health_score,
        }

    return {"comparison": stats}
