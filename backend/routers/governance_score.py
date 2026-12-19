"""Governance Score Router — compute and serve trust scores per agent."""

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func, delete
from database import get_db
from models import (
    Agent, AgentStatus, Violation, Incident, AuditLog, GovernanceScore,
    RiskLevel, ResolutionStatus, User,
)
from auth import get_current_user
from routers.user_scope import get_user_agent_ids, require_operator_access
from datetime import datetime

router = APIRouter(prefix="/api/governance-score", tags=["governance-score"])

GRADE_MAP = [
    (95, "A+"), (90, "A"), (85, "A-"), (80, "B+"), (75, "B"),
    (70, "B-"), (60, "C"), (50, "D"), (0, "F"),
]

def _grade(score: int) -> str:
    for threshold, grade in GRADE_MAP:
        if score >= threshold:
            return grade
    return "F"


async def compute_scores(db: AsyncSession, target_agent_ids: list[str] | None = None):
    """Recompute governance scores for target agents (or all if None) from real data."""
    if target_agent_ids is not None:
        if not target_agent_ids:
            return []
        agents = (await db.execute(select(Agent).where(Agent.agent_id.in_(target_agent_ids)))).scalars().all()
        await db.execute(delete(GovernanceScore).where(GovernanceScore.agent_id.in_(target_agent_ids)))
    else:
        agents = (await db.execute(select(Agent))).scalars().all()
        await db.execute(delete(GovernanceScore))

    scores = []
    for agent in agents:
        # Compliance: violation rate
        violation_rate = (agent.total_violations / max(agent.total_actions, 1)) * 100
        compliance = max(0, min(100, round(100 - violation_rate * 50)))

        # Cost efficiency
        cost_per_action = agent.total_cost_usd / max(agent.total_actions, 1)
        cost_eff = 100 if cost_per_action <= 0.001 else 85 if cost_per_action <= 0.01 else 70 if cost_per_action <= 0.05 else 50 if cost_per_action <= 0.1 else 30

        # Budget discipline
        budget_pct = (agent.tokens_used / max(agent.max_token_budget, 1)) * 100
        budget = 100 if budget_pct <= 50 else 85 if budget_pct <= 70 else 70 if budget_pct <= 85 else 50 if budget_pct <= 95 else 20

        # Reliability (health score from violations)
        reliability = max(0, min(100, 100 - agent.total_violations * 5))

        # Risk profile: count critical/high violations
        crit_stmt = select(func.count()).select_from(Violation).where(
            Violation.agent_id == agent.agent_id,
            Violation.severity == RiskLevel.CRITICAL,
        )
        high_stmt = select(func.count()).select_from(Violation).where(
            Violation.agent_id == agent.agent_id,
            Violation.severity == RiskLevel.HIGH,
        )
        crit_count = (await db.execute(crit_stmt)).scalar() or 0
        high_count = (await db.execute(high_stmt)).scalar() or 0
        open_crit_v = (await db.execute(
            select(func.count()).select_from(Violation).where(
                Violation.agent_id == agent.agent_id,
                Violation.severity == RiskLevel.CRITICAL,
                Violation.resolved == False,  # noqa: E712
            )
        )).scalar() or 0
        open_crit_inc = (await db.execute(
            select(func.count()).select_from(Incident).where(
                Incident.agent_id == agent.agent_id,
                Incident.severity == RiskLevel.CRITICAL,
                Incident.resolution_status == ResolutionStatus.LOCKED_PENDING_REVIEW,
            )
        )).scalar() or 0
        status_val = agent.status.value if hasattr(agent.status, "value") else str(agent.status)
        risk = max(0, 100 - crit_count * 20 - high_count * 10)

        # Track record
        track = 100 if agent.total_actions >= 10000 else 85 if agent.total_actions >= 1000 else 70 if agent.total_actions >= 100 else 50 if agent.total_actions >= 10 else 20

        overall = round(
            compliance * 0.25 + cost_eff * 0.15 + budget * 0.15 +
            reliability * 0.20 + risk * 0.15 + track * 0.10
        )

        # An agent cannot be actively Certified while LOCKED/DEACTIVATED or under an open CRITICAL incident
        is_suspended = (status_val != AgentStatus.ACTIVE.value) or (open_crit_v > 0) or (open_crit_inc > 0)

        score_obj = GovernanceScore(
            agent_id=agent.agent_id,
            overall_score=overall,
            grade=_grade(overall),
            certified=(overall >= 80) and (not is_suspended),
            compliance_score=compliance,
            cost_efficiency_score=cost_eff,
            budget_discipline_score=budget,
            reliability_score=reliability,
            risk_profile_score=risk,
            track_record_score=track,
        )
        db.add(score_obj)
        scores.append(score_obj)

    await db.commit()
    return scores


@router.get("")
async def list_scores(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    agent_ids = await get_user_agent_ids(user, db)
    if not agent_ids:
        return []
    result = await db.execute(
        select(GovernanceScore)
        .where(GovernanceScore.agent_id.in_(agent_ids))
        .order_by(GovernanceScore.overall_score.desc())
    )
    scores = result.scalars().all()
    if not scores:
        scores = await compute_scores(db, agent_ids)

    # Enrich with live operating status & open critical incident count
    agents_rows = (await db.execute(select(Agent).where(Agent.agent_id.in_(agent_ids)))).scalars().all()
    agent_status_map = {
        a.agent_id: (a.status.value if hasattr(a.status, "value") else str(a.status))
        for a in agents_rows
    }
    crit_v_rows = (await db.execute(
        select(Violation.agent_id, func.count())
        .where(
            Violation.agent_id.in_(agent_ids),
            Violation.severity == RiskLevel.CRITICAL,
            Violation.resolved == False,  # noqa: E712
        )
        .group_by(Violation.agent_id)
    )).all()
    crit_i_rows = (await db.execute(
        select(Incident.agent_id, func.count())
        .where(
            Incident.agent_id.in_(agent_ids),
            Incident.severity == RiskLevel.CRITICAL,
            Incident.resolution_status == ResolutionStatus.LOCKED_PENDING_REVIEW,
        )
        .group_by(Incident.agent_id)
    )).all()
    open_crit_map: dict[str, int] = {}
    for aid, cnt in crit_v_rows:
        open_crit_map[aid] = open_crit_map.get(aid, 0) + int(cnt)
    for aid, cnt in crit_i_rows:
        open_crit_map[aid] = open_crit_map.get(aid, 0) + int(cnt)

    payload = []
    for s in scores:
        ag_status = agent_status_map.get(s.agent_id, AgentStatus.ACTIVE.value)
        open_crit = open_crit_map.get(s.agent_id, 0)
        suspended = (ag_status != AgentStatus.ACTIVE.value) or (open_crit > 0)
        eff_certified = bool(s.certified) and not suspended
        cert_status = "SUSPENDED" if suspended else ("CERTIFIED" if eff_certified else "UNCERTIFIED")
        payload.append({
            "score_id": s.score_id, "agent_id": s.agent_id, "overall_score": s.overall_score,
            "grade": s.grade, "certified": eff_certified,
            "certification_status": cert_status,
            "suspended": suspended,
            "agent_status": ag_status,
            "open_critical_incidents": open_crit,
            "dimensions": [
                {"name": "Compliance", "icon": "shield", "score": s.compliance_score, "weight": 0.25, "description": "Policy adherence & violation rate", "color": "#3b82f6"},
                {"name": "Cost Efficiency", "icon": "dollar", "score": s.cost_efficiency_score, "weight": 0.15, "description": "Cost per action optimization", "color": "#10b981"},
                {"name": "Budget Discipline", "icon": "zap", "score": s.budget_discipline_score, "weight": 0.15, "description": "Token budget utilization", "color": "#8b5cf6"},
                {"name": "Reliability", "icon": "activity", "score": s.reliability_score, "weight": 0.20, "description": "Health score & uptime", "color": "#f59e0b"},
                {"name": "Risk Profile", "icon": "alert", "score": s.risk_profile_score, "weight": 0.15, "description": "Severity of past violations", "color": "#ef4444"},
                {"name": "Proven Track Record", "icon": "trending", "score": s.track_record_score, "weight": 0.10, "description": "Volume of governed actions", "color": "#06b6d4"},
            ],
            "computed_at": str(s.computed_at),
        })
    return payload


@router.post("/recompute")
async def recompute_scores(
    user: User = Depends(require_operator_access),
    db: AsyncSession = Depends(get_db),
):
    agent_ids = await get_user_agent_ids(user, db)
    scores = await compute_scores(db, agent_ids)
    return {"recomputed": len(scores)}
