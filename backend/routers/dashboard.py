"""Dashboard Router — aggregated stats for the UI (auth-protected, user-scoped)."""

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func
from datetime import datetime, timedelta
from database import get_db
from models import (
    Agent, AuditLog, Violation, Anomaly, Incident,
    ApprovalRequest, AgentStatus, ApprovalStatus, RiskLevel, User,
)
from schemas import DashboardStats, AgentHealthScore, AgentCostData
from auth import get_current_user
from routers.user_scope import get_org_agent_ids, get_user_org_id, get_admin_org_id_if_full_access

router = APIRouter(prefix="/api/dashboard", tags=["dashboard"])


@router.get("/stats", response_model=DashboardStats)
async def get_dashboard_stats(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    admin_org_id = await get_admin_org_id_if_full_access(user, db)
    if admin_org_id:
        agent_scope = select(Agent.agent_id).where(Agent.org_id == admin_org_id)
        sq_total = (
            select(func.count())
            .select_from(Agent)
            .where(Agent.org_id == admin_org_id)
            .scalar_subquery()
        )
    else:
        agent_ids = await get_org_agent_ids(user, db)
        if not agent_ids:
            return DashboardStats(
                total_agents=0,
                active_agents=0,
                locked_agents=0,
                total_events=0,
                total_violations=0,
                total_anomalies=0,
                total_incidents=0,
                pending_approvals=0,
                total_cost_usd=0.0,
                violations_by_severity={"LOW": 0, "MEDIUM": 0, "HIGH": 0, "CRITICAL": 0},
                events_last_24h=0,
            )
        agent_scope = agent_ids
        sq_total = None

    cutoff = datetime.utcnow() - timedelta(hours=24)

    # Collapse 11+ sequential COUNT/SUM round-trips into ONE single SQL query
    # (critical for cross-region WAN databases like Render <-> Neon)
    sq_active = (
        select(func.count())
        .select_from(Agent)
        .where(Agent.agent_id.in_(agent_scope), Agent.status == AgentStatus.ACTIVE)
        .scalar_subquery()
    )
    sq_locked = (
        select(func.count())
        .select_from(Agent)
        .where(Agent.agent_id.in_(agent_scope), Agent.status == AgentStatus.LOCKED)
        .scalar_subquery()
    )
    sq_cost = (
        select(func.coalesce(func.sum(Agent.total_cost_usd), 0.0))
        .select_from(Agent)
        .where(Agent.agent_id.in_(agent_scope))
        .scalar_subquery()
    )
    sq_events = (
        select(func.count())
        .select_from(AuditLog)
        .where(AuditLog.agent_id.in_(agent_scope))
        .scalar_subquery()
    )
    sq_recent = (
        select(func.count())
        .select_from(AuditLog)
        .where(AuditLog.agent_id.in_(agent_scope), AuditLog.timestamp >= cutoff)
        .scalar_subquery()
    )
    sq_violations = (
        select(func.count())
        .select_from(Violation)
        .where(Violation.agent_id.in_(agent_scope))
        .scalar_subquery()
    )
    sq_v_low = (
        select(func.count())
        .select_from(Violation)
        .where(Violation.agent_id.in_(agent_scope), Violation.severity == RiskLevel.LOW)
        .scalar_subquery()
    )
    sq_v_med = (
        select(func.count())
        .select_from(Violation)
        .where(Violation.agent_id.in_(agent_scope), Violation.severity == RiskLevel.MEDIUM)
        .scalar_subquery()
    )
    sq_v_high = (
        select(func.count())
        .select_from(Violation)
        .where(Violation.agent_id.in_(agent_scope), Violation.severity == RiskLevel.HIGH)
        .scalar_subquery()
    )
    sq_v_crit = (
        select(func.count())
        .select_from(Violation)
        .where(Violation.agent_id.in_(agent_scope), Violation.severity == RiskLevel.CRITICAL)
        .scalar_subquery()
    )
    sq_anomalies = (
        select(func.count())
        .select_from(Anomaly)
        .where(Anomaly.agent_id.in_(agent_scope))
        .scalar_subquery()
    )
    sq_incidents = (
        select(func.count())
        .select_from(Incident)
        .where(Incident.agent_id.in_(agent_scope))
        .scalar_subquery()
    )
    sq_pending = (
        select(func.count())
        .select_from(ApprovalRequest)
        .where(
            ApprovalRequest.agent_id.in_(agent_scope),
            ApprovalRequest.status == ApprovalStatus.PENDING,
        )
        .scalar_subquery()
    )

    cols = [
        sq_active.label("active_agents"),
        sq_locked.label("locked_agents"),
        sq_cost.label("total_cost_usd"),
        sq_events.label("total_events"),
        sq_recent.label("events_last_24h"),
        sq_violations.label("total_violations"),
        sq_v_low.label("v_low"),
        sq_v_med.label("v_med"),
        sq_v_high.label("v_high"),
        sq_v_crit.label("v_crit"),
        sq_anomalies.label("total_anomalies"),
        sq_incidents.label("total_incidents"),
        sq_pending.label("pending_approvals"),
    ]
    if sq_total is not None:
        cols.append(sq_total.label("total_agents"))

    row = (await db.execute(select(*cols))).one()

    total_agents_val = int(row.total_agents or 0) if sq_total is not None else len(agent_ids)

    return DashboardStats(
        total_agents=total_agents_val,
        active_agents=int(row.active_agents or 0),
        locked_agents=int(row.locked_agents or 0),
        total_events=int(row.total_events or 0),
        total_violations=int(row.total_violations or 0),
        total_anomalies=int(row.total_anomalies or 0),
        total_incidents=int(row.total_incidents or 0),
        pending_approvals=int(row.pending_approvals or 0),
        total_cost_usd=round(float(row.total_cost_usd or 0.0), 2),
        violations_by_severity={
            "LOW": int(row.v_low or 0),
            "MEDIUM": int(row.v_med or 0),
            "HIGH": int(row.v_high or 0),
            "CRITICAL": int(row.v_crit or 0),
        },
        events_last_24h=int(row.events_last_24h or 0),
    )


@router.get("/health", response_model=list[AgentHealthScore])
async def get_agent_health(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    agent_ids = await get_org_agent_ids(user, db)
    if not agent_ids:
        return []
    result = await db.execute(
        select(Agent).where(Agent.agent_id.in_(agent_ids)).order_by(Agent.agent_name)
    )
    agents = result.scalars().all()
    scores = []

    for agent in agents:
        violation_penalty = min(agent.total_violations * 5, 50)
        cost_ratio = (agent.tokens_used / agent.max_token_budget) if agent.max_token_budget > 0 else 0
        cost_penalty = max(0, (cost_ratio - 1.0) * 30)
        health = max(0.0, min(100.0, 100.0 - violation_penalty - cost_penalty))

        scores.append(AgentHealthScore(
            agent_id=agent.agent_id,
            agent_name=agent.agent_name,
            health_score=round(health, 1),
            total_actions=agent.total_actions,
            total_violations=agent.total_violations,
            total_cost_usd=round(agent.total_cost_usd, 2),
            status=agent.status,
        ))

    return sorted(scores, key=lambda s: s.health_score, reverse=True)


@router.get("/costs", response_model=list[AgentCostData])
async def get_agent_costs(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    agent_ids = await get_org_agent_ids(user, db)
    if not agent_ids:
        return []
    result = await db.execute(
        select(Agent).where(Agent.agent_id.in_(agent_ids)).order_by(Agent.agent_name)
    )
    agents = result.scalars().all()

    return [
        AgentCostData(
            agent_id=a.agent_id,
            agent_name=a.agent_name,
            tokens_used=a.tokens_used,
            max_token_budget=a.max_token_budget,
            total_cost_usd=round(a.total_cost_usd, 2),
            budget_usage_pct=round(
                (a.tokens_used / a.max_token_budget * 100) if a.max_token_budget > 0 else 0, 1
            ),
        )
        for a in agents
    ]
