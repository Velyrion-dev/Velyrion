"""Threat Intelligence Router — pattern detection from real violations."""

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func, delete
from database import get_db
from models import Violation, ThreatPattern, User
from auth import get_current_user
from routers.user_scope import get_user_agent_ids, get_user_org_id, require_operator_access

router = APIRouter(prefix="/api/threat-intel", tags=["threat-intel"])

MITIGATIONS = {
    "UNAUTHORIZED_TOOL": "Restrict the agent's allowed_tools list. Add the tool to the blocked list or update the permission profile.",
    "TOKEN_BUDGET_EXCEEDED": "Increase max_token_budget or optimize prompts. Consider token-aware caching.",
    "DATA_SOURCE_VIOLATION": "Update data_access_level to match required sources. Implement data masking.",
    "CONFIDENCE_TOO_LOW": "Review model configuration. Upgrade model or improve prompt engineering.",
    "RATE_LIMIT_VIOLATION": "Implement exponential backoff. Add request queuing.",
    "COST_THRESHOLD_EXCEEDED": "Set tighter per-action cost limits. Implement cost-aware model routing.",
}


async def detect_patterns(db: AsyncSession, org_id: str | None = None, agent_ids: list[str] | None = None):
    """Analyze violations within org/agent scope to detect threat patterns."""
    if agent_ids is not None:
        if not agent_ids:
            if org_id:
                await db.execute(delete(ThreatPattern).where(ThreatPattern.org_id == org_id))
                await db.commit()
            return []
        violations = (
            await db.execute(
                select(Violation)
                .where(Violation.agent_id.in_(agent_ids))
                .order_by(Violation.timestamp.desc())
            )
        ).scalars().all()
    else:
        violations = (await db.execute(select(Violation).order_by(Violation.timestamp.desc()))).scalars().all()

    if org_id:
        await db.execute(delete(ThreatPattern).where(ThreatPattern.org_id == org_id))
    else:
        await db.execute(delete(ThreatPattern).where(ThreatPattern.org_id.is_(None)))

    pattern_map = {}
    for v in violations:
        key = v.violation_type
        if key not in pattern_map:
            pattern_map[key] = {
                "type": key, "severity": v.severity, "description": v.description,
                "occurrences": 0, "agents": set(), "first_seen": v.timestamp, "last_seen": v.timestamp,
            }
        pattern_map[key]["occurrences"] += 1
        pattern_map[key]["agents"].add(v.agent_id)
        if v.timestamp < pattern_map[key]["first_seen"]:
            pattern_map[key]["first_seen"] = v.timestamp
        if v.timestamp > pattern_map[key]["last_seen"]:
            pattern_map[key]["last_seen"] = v.timestamp

    patterns = []
    for key, data in pattern_map.items():
        tp = ThreatPattern(
            org_id=org_id,
            pattern_type=data["type"], severity=data["severity"], description=data["description"],
            occurrences=data["occurrences"], affected_agents=list(data["agents"]),
            mitigation=MITIGATIONS.get(key, "Review violation pattern and update governance policy."),
            first_seen=data["first_seen"], last_seen=data["last_seen"],
        )
        db.add(tp)
        patterns.append(tp)

    await db.commit()
    return patterns


@router.get("/patterns")
async def list_patterns(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    org_id = await get_user_org_id(user, db)
    agent_ids = await get_user_agent_ids(user, db)
    if not agent_ids:
        return []
    if org_id:
        stmt = select(ThreatPattern).where(ThreatPattern.org_id == org_id).order_by(ThreatPattern.occurrences.desc())
    else:
        stmt = select(ThreatPattern).where(ThreatPattern.org_id.is_(None)).order_by(ThreatPattern.occurrences.desc())
    result = await db.execute(stmt)
    patterns = result.scalars().all()
    if not patterns:
        patterns = await detect_patterns(db, org_id=org_id, agent_ids=agent_ids)
    return [
        {
            "pattern_id": p.pattern_id, "pattern_type": p.pattern_type, "severity": p.severity,
            "description": p.description, "occurrences": p.occurrences,
            "affected_agents": p.affected_agents, "mitigation": p.mitigation,
            "first_seen": str(p.first_seen), "last_seen": str(p.last_seen),
        }
        for p in patterns
    ]


@router.get("/feed")
async def threat_feed(limit: int = 20, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    agent_ids = await get_user_agent_ids(user, db)
    if not agent_ids:
        return []
    result = await db.execute(select(Violation).where(Violation.agent_id.in_(agent_ids)).order_by(Violation.timestamp.desc()).limit(limit))
    violations = result.scalars().all()
    return [
        {"timestamp": str(v.timestamp), "type": v.violation_type, "agent_id": v.agent_id,
         "severity": v.severity, "detail": v.description}
        for v in violations
    ]


@router.get("/hourly")
async def hourly_distribution(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    agent_ids = await get_user_agent_ids(user, db)
    if not agent_ids:
        return {"hours": [0] * 24}
    violations = (await db.execute(select(Violation).where(Violation.agent_id.in_(agent_ids)))).scalars().all()
    hours = [0] * 24
    for v in violations:
        try:
            hours[v.timestamp.hour] += 1
        except Exception:
            pass
    return {"hours": hours}


@router.post("/redetect")
async def redetect_patterns(user: User = Depends(require_operator_access), db: AsyncSession = Depends(get_db)):
    org_id = await get_user_org_id(user, db)
    agent_ids = await get_user_agent_ids(user, db)
    patterns = await detect_patterns(db, org_id=org_id, agent_ids=agent_ids)
    return {"detected": len(patterns)}
