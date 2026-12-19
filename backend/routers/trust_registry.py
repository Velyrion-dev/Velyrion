"""Trust Registry Router — agent trust scores and tier management."""

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, delete, func
from database import get_db
from models import Agent, AgentStatus, Incident, ResolutionStatus, RiskLevel, TrustRegistryEntry, User, Violation
from auth import get_current_user
from routers.user_scope import get_user_agent_ids, require_operator_access

router = APIRouter(prefix="/api/trust-registry", tags=["trust-registry"])


def compute_trust(agent: Agent, open_critical: int = 0) -> dict:
    status_val = agent.status.value if hasattr(agent.status, "value") else str(agent.status)
    is_active = status_val == AgentStatus.ACTIVE.value
    suspended = (not is_active) or (open_critical > 0)
    score = max(20, min(99, round(
        (40 if agent.total_actions > 0 else 10) +
        (30 if agent.total_violations == 0 else max(0, 30 - agent.total_violations * 5)) +
        (15 if is_active else 5) +
        (15 if agent.max_token_budget > 0 and agent.tokens_used < agent.max_token_budget * 0.8 else 5)
    )))
    tier = "platinum" if score >= 95 else "gold" if score >= 85 else "silver" if score >= 70 else "bronze" if score >= 50 else "unverified"
    return {
        "trust_score": score,
        "tier": "suspended" if suspended else tier,
        "verified": (score >= 70) and (not suspended),
        "suspended": suspended,
        "agent_status": status_val,
    }


async def _open_critical_map(db: AsyncSession, agent_ids: list[str]) -> dict[str, int]:
    if not agent_ids:
        return {}
    counts: dict[str, int] = {}
    v_rows = (await db.execute(
        select(Violation.agent_id, func.count())
        .where(
            Violation.agent_id.in_(agent_ids),
            Violation.severity == RiskLevel.CRITICAL,
            Violation.resolved == False,  # noqa: E712
        )
        .group_by(Violation.agent_id)
    )).all()
    i_rows = (await db.execute(
        select(Incident.agent_id, func.count())
        .where(
            Incident.agent_id.in_(agent_ids),
            Incident.severity == RiskLevel.CRITICAL,
            Incident.resolution_status == ResolutionStatus.LOCKED_PENDING_REVIEW,
        )
        .group_by(Incident.agent_id)
    )).all()
    for aid, cnt in v_rows:
        counts[aid] = counts.get(aid, 0) + int(cnt)
    for aid, cnt in i_rows:
        counts[aid] = counts.get(aid, 0) + int(cnt)
    return counts


async def build_registry(db: AsyncSession, target_agent_ids: list[str] | None = None):
    if target_agent_ids is not None:
        if not target_agent_ids:
            return []
        agents = (await db.execute(select(Agent).where(Agent.agent_id.in_(target_agent_ids)))).scalars().all()
        await db.execute(delete(TrustRegistryEntry).where(TrustRegistryEntry.agent_id.in_(target_agent_ids)))
    else:
        agents = (await db.execute(select(Agent))).scalars().all()
        await db.execute(delete(TrustRegistryEntry))

    crit_map = await _open_critical_map(db, [a.agent_id for a in agents])
    TAG_POOL = ["NLP", "Vision", "Data Pipeline", "Customer Service", "Security", "DevOps", "Analytics", "Automation", "Research", "Finance"]
    entries = []
    for i, agent in enumerate(agents):
        trust = compute_trust(agent, open_critical=crit_map.get(agent.agent_id, 0))
        seed = len(agent.agent_name) + i
        tags = [TAG_POOL[j] for j in range(len(TAG_POOL)) if (seed + j) % 3 == 0][:3]
        entry = TrustRegistryEntry(
            agent_id=agent.agent_id, trust_score=trust["trust_score"],
            tier=trust["tier"], verified=trust["verified"], tags=tags,
            integrations=max(1, (seed * 3) % 12),
        )
        db.add(entry)
        entries.append(entry)

    await db.commit()
    return entries


@router.get("")
async def list_registry(tier: str | None = None, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    agent_ids = await get_user_agent_ids(user, db)
    if not agent_ids:
        return []
    stmt = select(TrustRegistryEntry).where(TrustRegistryEntry.agent_id.in_(agent_ids)).order_by(TrustRegistryEntry.trust_score.desc())
    if tier:
        stmt = stmt.where(TrustRegistryEntry.tier == tier)
    result = await db.execute(stmt)
    entries = result.scalars().all()
    if not entries and not tier:
        entries = await build_registry(db, agent_ids)
    agents_rows = (await db.execute(select(Agent).where(Agent.agent_id.in_(agent_ids)))).scalars().all()
    status_map = {a.agent_id: (a.status.value if hasattr(a.status, "value") else str(a.status)) for a in agents_rows}
    crit_map = await _open_critical_map(db, agent_ids)
    out = []
    for e in entries:
        ag_status = status_map.get(e.agent_id, AgentStatus.ACTIVE.value)
        open_crit = crit_map.get(e.agent_id, 0)
        suspended = (ag_status != AgentStatus.ACTIVE.value) or (open_crit > 0)
        out.append({
            "entry_id": e.entry_id, "agent_id": e.agent_id, "trust_score": e.trust_score,
            "tier": "suspended" if suspended else e.tier,
            "verified": bool(e.verified) and not suspended,
            "suspended": suspended,
            "agent_status": ag_status,
            "open_critical_incidents": open_crit,
            "tags": e.tags,
            "integrations": e.integrations, "last_audit": str(e.last_audit),
        })
    return out


@router.post("/rebuild")
async def rebuild(user: User = Depends(require_operator_access), db: AsyncSession = Depends(get_db)):
    agent_ids = await get_user_agent_ids(user, db)
    entries = await build_registry(db, agent_ids)
    return {"rebuilt": len(entries)}
