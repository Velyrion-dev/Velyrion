"""Multi-Agent Protocol Router — inter-agent flow governance and policies."""

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func
from database import get_db
from models import AgentFlow, InterAgentPolicy, Agent, User
from pydantic import BaseModel
from auth import get_current_user
from routers.user_scope import get_user_agent_ids, get_user_org_id, require_operator_access

router = APIRouter(prefix="/api/multi-agent", tags=["multi-agent"])


class FlowCreate(BaseModel):
    from_agent_id: str
    to_agent_id: str
    action: str
    status: str = "governed"


class PolicyCreate(BaseModel):
    name: str
    rule: str
    enforcement: str = "enforced"


@router.get("/flows")
async def list_flows(limit: int = 50, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    agent_ids = await get_user_agent_ids(user, db)
    if not agent_ids:
        return []
    result = await db.execute(
        select(AgentFlow)
        .where((AgentFlow.from_agent_id.in_(agent_ids)) | (AgentFlow.to_agent_id.in_(agent_ids)))
        .order_by(AgentFlow.timestamp.desc()).limit(limit)
    )
    flows = result.scalars().all()

    agent_map = {}
    agents = (await db.execute(select(Agent).where(Agent.agent_id.in_(agent_ids)))).scalars().all()
    for a in agents:
        agent_map[a.agent_id] = a.agent_name

    return [
        {
            "flow_id": f.flow_id, "from_agent_id": f.from_agent_id,
            "from_agent_name": agent_map.get(f.from_agent_id, f.from_agent_id),
            "to_agent_id": f.to_agent_id,
            "to_agent_name": agent_map.get(f.to_agent_id, f.to_agent_id),
            "action": f.action, "status": f.status, "timestamp": str(f.timestamp),
        }
        for f in flows
    ]


@router.post("/flows")
async def create_flow(data: FlowCreate, user: User = Depends(require_operator_access), db: AsyncSession = Depends(get_db)):
    agent_ids = await get_user_agent_ids(user, db)
    if data.from_agent_id not in agent_ids and data.to_agent_id not in agent_ids:
        raise HTTPException(404, "Referenced agent not found in your scope")
    flow = AgentFlow(
        from_agent_id=data.from_agent_id, to_agent_id=data.to_agent_id,
        action=data.action, status=data.status,
    )
    db.add(flow)
    await db.commit()
    return {"flow_id": flow.flow_id, "status": flow.status}


@router.get("/flows/stats")
async def flow_stats(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    agent_ids = await get_user_agent_ids(user, db)
    if not agent_ids:
        return {"total": 0, "governed": 0, "blocked": 0, "pending": 0}
    scope_filter = (AgentFlow.from_agent_id.in_(agent_ids)) | (AgentFlow.to_agent_id.in_(agent_ids))
    total = (await db.execute(select(func.count()).select_from(AgentFlow).where(scope_filter))).scalar() or 0
    governed = (await db.execute(select(func.count()).where(scope_filter, AgentFlow.status == "governed"))).scalar() or 0
    blocked = (await db.execute(select(func.count()).where(scope_filter, AgentFlow.status == "blocked"))).scalar() or 0
    pending = (await db.execute(select(func.count()).where(scope_filter, AgentFlow.status == "pending"))).scalar() or 0
    return {"total": total, "governed": governed, "blocked": blocked, "pending": pending}


@router.get("/policies")
async def list_policies(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    org_id = await get_user_org_id(user, db)
    if not org_id:
        return []
    result = await db.execute(
        select(InterAgentPolicy).where(InterAgentPolicy.org_id == org_id).order_by(InterAgentPolicy.created_at.desc())
    )
    policies = result.scalars().all()
    return [
        {
            "policy_id": p.policy_id, "name": p.name, "rule": p.rule,
            "enforcement": p.enforcement, "created_at": str(p.created_at),
        }
        for p in policies
    ]


@router.post("/policies")
async def create_policy(data: PolicyCreate, user: User = Depends(require_operator_access), db: AsyncSession = Depends(get_db)):
    org_id = await get_user_org_id(user, db)
    policy = InterAgentPolicy(org_id=org_id, name=data.name, rule=data.rule, enforcement=data.enforcement)
    db.add(policy)
    await db.commit()
    return {"policy_id": policy.policy_id}
