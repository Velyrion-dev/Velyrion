"""Agent Registry Router — CRUD operations for AI agent profiles (auth-protected)."""

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func
from database import get_db
from models import Agent, AgentStatus, User, Organization
from schemas import AgentCreate, AgentUpdate, AgentResponse
from auth import get_current_user, decode_token
from models import AgentGroupMember, AgentGroupAssignment
from routers.user_scope import get_user_org_id, get_user_agent_ids, require_operator_access
from routers.api_keys import resolve_sdk_org_id

router = APIRouter(prefix="/api/agents", tags=["agents"])


# ── Helper: verify agent belongs to current user ─────────────────────────────

async def _get_user_agent(agent_id: str, user: User, db: AsyncSession) -> Agent:
    """Fetch an agent and verify it belongs to the current user's accessible scope."""
    agent = await db.get(Agent, agent_id)
    if not agent:
        raise HTTPException(status_code=404, detail="Agent not found")
    allowed_ids = await get_user_agent_ids(user, db)
    if agent.agent_id in allowed_ids:
        return agent
    raise HTTPException(status_code=404, detail="Agent not found")


# ── CRUD ─────────────────────────────────────────────────────────────────────

@router.post("", response_model=AgentResponse, status_code=201)
async def register_agent(
    data: AgentCreate,
    user: User = Depends(require_operator_access),
    db: AsyncSession = Depends(get_db),
):
    org_id = await get_user_org_id(user, db)
    if org_id:
        org = await db.get(Organization, org_id)
        if org and org.max_agents:
            active_count = (
                await db.execute(
                    select(func.count())
                    .select_from(Agent)
                    .where(Agent.org_id == org_id, Agent.status != AgentStatus.DEACTIVATED)
                )
            ).scalar() or 0
            if active_count >= org.max_agents:
                raise HTTPException(
                    status_code=402,
                    detail=f"Plan quota reached ({active_count}/{org.max_agents} agents on '{org.plan}' plan). Upgrade your workspace plan in Organization Settings.",
                )
    agent = Agent(
        agent_name=data.agent_name,
        owner_id=user.user_id,
        owner_email=user.email,
        org_id=org_id,
        department=data.department,
        allowed_tools=data.allowed_tools,
        allowed_data_sources=data.allowed_data_sources,
        max_token_budget=data.max_token_budget,
        max_task_duration_seconds=data.max_task_duration_seconds,
        requires_human_approval_for=data.requires_human_approval_for,
        compliance_frameworks=data.compliance_frameworks,
    )
    db.add(agent)
    await db.flush()

    # If creator is an Operator scoped by groups, link new agent to their groups so they can see it
    if org_id:
        grp_res = await db.execute(
            select(AgentGroupMember.group_id).where(AgentGroupMember.user_id == user.user_id)
        )
        for (gid,) in grp_res.all():
            db.add(AgentGroupAssignment(group_id=gid, agent_id=agent.agent_id))

    await db.commit()
    await db.refresh(agent)
    return agent


async def _resolve_agent_viewer(request: Request, db: AsyncSession) -> list[str]:
    """Allow JWT user OR org-scoped `vlr_sk_...` SDK API key (for SDK CLI)."""
    sdk_org_id = await resolve_sdk_org_id(request, db)
    if sdk_org_id:
        if sdk_org_id == "__legacy__":
            rows = (await db.execute(select(Agent.agent_id))).all()
        else:
            rows = (await db.execute(select(Agent.agent_id).where(Agent.org_id == sdk_org_id))).all()
        return [r[0] for r in rows]

    auth_hdr = request.headers.get("authorization", "").strip()
    if not auth_hdr.lower().startswith("bearer "):
        raise HTTPException(status_code=401, detail="Not authenticated. Provide a Bearer token or x-api-key.")
    try:
        payload = decode_token(auth_hdr[7:].strip())
        if payload.get("type") == "workload" and payload.get("org_id"):
            w_org_id = str(payload["org_id"])
            rows = (await db.execute(select(Agent.agent_id).where(Agent.org_id == w_org_id))).all()
            return [r[0] for r in rows]
        if payload.get("type") != "access" or not payload.get("sub"):
            raise HTTPException(status_code=401, detail="Invalid token")
        user = await db.get(User, payload["sub"])
        if not user:
            raise HTTPException(status_code=401, detail="User not found")
        return await get_user_agent_ids(user, db)
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(status_code=401, detail="Token expired or invalid")


@router.get("", response_model=list[AgentResponse])
async def list_agents(
    request: Request,
    department: str | None = None,
    status: str | None = None,
    db: AsyncSession = Depends(get_db),
):
    allowed_ids = await _resolve_agent_viewer(request, db)
    if not allowed_ids:
        return []
    stmt = select(Agent).where(Agent.agent_id.in_(allowed_ids)).order_by(Agent.created_at.desc())
    if department:
        stmt = stmt.where(Agent.department == department)
    if status:
        stmt = stmt.where(Agent.status == status)
    result = await db.execute(stmt)
    return result.scalars().all()


@router.get("/{agent_id}", response_model=AgentResponse)
async def get_agent(
    agent_id: str,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    allowed_ids = await _resolve_agent_viewer(request, db)
    agent = await db.get(Agent, agent_id)
    if not agent or agent.agent_id not in allowed_ids:
        raise HTTPException(status_code=404, detail="Agent not found")
    return agent


@router.put("/{agent_id}", response_model=AgentResponse)
async def update_agent(
    agent_id: str,
    data: AgentUpdate,
    user: User = Depends(require_operator_access),
    db: AsyncSession = Depends(get_db),
):
    agent = await _get_user_agent(agent_id, user, db)
    update_data = data.model_dump(exclude_unset=True)
    # Security: never allow owner_id to be changed via update
    update_data.pop("owner_id", None)
    update_data.pop("owner_email", None)
    for field, value in update_data.items():
        setattr(agent, field, value)
    await db.commit()
    await db.refresh(agent)
    return agent


@router.delete("/{agent_id}")
async def deactivate_agent(
    agent_id: str,
    user: User = Depends(require_operator_access),
    db: AsyncSession = Depends(get_db),
):
    agent = await _get_user_agent(agent_id, user, db)
    agent.status = AgentStatus.DEACTIVATED
    await db.commit()
    return {"status": "deactivated", "agent_id": agent_id}
