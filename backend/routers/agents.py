"""Agent Registry Router — CRUD operations for AI agent profiles (auth-protected)."""

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func
from database import get_db
from models import Agent, AgentStatus, User, Organization
from schemas import AgentCreate, AgentUpdate, AgentResponse
from auth import (
    get_current_user, decode_token, load_user_with_membership,
    assert_org_active, assert_user_and_org_active, extract_access_token, enforce_csrf_if_cookie,
)
from models import AgentGroupMember, AgentGroupAssignment
from routers.user_scope import (
    get_user_org_id, get_user_agent_ids, get_admin_org_id_if_full_access, require_operator_access,
)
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


async def _resolve_agent_filter(request: Request, db: AsyncSession) -> tuple[str | None, list[str] | None]:
    """
    Resolve caller scope in minimal DB round-trips.
    Returns (org_id, allowed_ids):
    - ("__all__", None) for legacy unscoped SDK key
    - (org_id, None) for full-org SDK key, workload JWT, or SUPER_ADMIN/ADMIN user
    - (None, [ids]) for group-scoped OPERATOR/VIEWER or org-less user
    """
    sdk_org_id = await resolve_sdk_org_id(request, db, required_scope="agents:read")
    if sdk_org_id:
        if sdk_org_id == "__legacy__":
            return "__all__", None
        return sdk_org_id, None

    raw_token, via_cookie = extract_access_token(request)
    if not raw_token:
        raise HTTPException(status_code=401, detail="Not authenticated. Provide a Bearer token, session cookie, or x-api-key.")
    enforce_csrf_if_cookie(request, via_cookie)
    try:
        payload = decode_token(raw_token)
        if payload.get("type") == "workload" and payload.get("org_id"):
            wl_org_id = str(payload["org_id"])
            await assert_org_active(wl_org_id, db)
            return wl_org_id, None
        if payload.get("type") != "access" or not payload.get("sub"):
            raise HTTPException(status_code=401, detail="Invalid token")
        user = await load_user_with_membership(payload["sub"], db)
        if not user:
            raise HTTPException(status_code=401, detail="User not found")
        await assert_user_and_org_active(user, db)
        full_org_id = await get_admin_org_id_if_full_access(user, db)
        if full_org_id:
            return full_org_id, None
        return None, await get_user_agent_ids(user, db)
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
    org_id, allowed_ids = await _resolve_agent_filter(request, db)
    stmt = select(Agent).order_by(Agent.created_at.desc())
    if org_id == "__all__":
        pass
    elif org_id:
        stmt = stmt.where(Agent.org_id == org_id)
    elif allowed_ids:
        stmt = stmt.where(Agent.agent_id.in_(allowed_ids))
    else:
        return []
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
    org_id, allowed_ids = await _resolve_agent_filter(request, db)
    agent = await db.get(Agent, agent_id)
    if not agent:
        raise HTTPException(status_code=404, detail="Agent not found")
    if org_id == "__all__":
        return agent
    if org_id and agent.org_id == org_id:
        return agent
    if allowed_ids and agent.agent_id in allowed_ids:
        return agent
    raise HTTPException(status_code=404, detail="Agent not found")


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
