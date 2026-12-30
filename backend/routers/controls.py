"""Agent Control Router — Kill switch, pause, unlock (auth-protected, user-scoped)."""

from fastapi import APIRouter, Depends, HTTPException, Request
import os
from sqlalchemy.ext.asyncio import AsyncSession
from pydantic import BaseModel
from database import get_db
from models import Agent, AgentStatus, Violation, RiskLevel, User, UserRole
from engines.alert_engine import dispatch_alert
from models import AlertType
from routers.user_scope import get_user_agent_ids, require_operator_access

router = APIRouter(prefix="/api/agents", tags=["agent-control"])


class ControlAction(BaseModel):
    reason: str = ""


class ControlResponse(BaseModel):
    agent_id: str
    agent_name: str
    action: str
    previous_status: str
    new_status: str
    message: str


async def _get_user_agent(agent_id: str, user: User, db: AsyncSession) -> Agent:
    """Fetch an agent and verify it belongs to the current user's scope."""
    agent = await db.get(Agent, agent_id)
    if not agent:
        raise HTTPException(404, "Agent not found")
    allowed_ids = await get_user_agent_ids(user, db)
    if agent.agent_id in allowed_ids:
        return agent
    raise HTTPException(404, "Agent not found")


# ── Kill Agent (Emergency Termination) ───────────────────────────────────

@router.post("/{agent_id}/kill", response_model=ControlResponse)
async def kill_agent(
    agent_id: str,
    body: ControlAction,
    user: User = Depends(require_operator_access),
    db: AsyncSession = Depends(get_db),
):
    agent = await _get_user_agent(agent_id, user, db)
    previous = agent.status.value
    agent.status = AgentStatus.LOCKED

    violation = Violation(
        agent_id=agent_id,
        violation_type="MANUAL_KILL_SWITCH",
        description=f"Agent '{agent.agent_name}' manually terminated via kill switch. Reason: {body.reason or 'No reason given'}",
        severity=RiskLevel.CRITICAL,
        action_taken="AGENT_KILLED",
    )
    db.add(violation)

    await dispatch_alert(
        db, AlertType.INCIDENT, agent_id,
        f"KILL SWITCH activated for {agent.agent_name}: {body.reason}",
        RiskLevel.CRITICAL, "AGENT_KILLED",
        "Agent has been locked. Review incident and unlock manually.",
    )

    await db.commit()

    return ControlResponse(
        agent_id=agent_id, agent_name=agent.agent_name,
        action="KILL", previous_status=previous, new_status="LOCKED",
        message=f"Agent '{agent.agent_name}' has been killed and locked.",
    )


# ── Pause Agent ──────────────────────────────────────────────────────────

@router.post("/{agent_id}/pause", response_model=ControlResponse)
async def pause_agent(
    agent_id: str,
    body: ControlAction,
    user: User = Depends(require_operator_access),
    db: AsyncSession = Depends(get_db),
):
    agent = await _get_user_agent(agent_id, user, db)
    previous = agent.status.value
    agent.status = AgentStatus.DEACTIVATED

    await dispatch_alert(
        db, AlertType.HITL_REQUIRED, agent_id,
        f"Agent '{agent.agent_name}' paused: {body.reason}",
        RiskLevel.MEDIUM, "AGENT_PAUSED",
        "Review agent and decide whether to resume or lock.",
    )

    await db.commit()

    return ControlResponse(
        agent_id=agent_id, agent_name=agent.agent_name,
        action="PAUSE", previous_status=previous, new_status="DEACTIVATED",
        message=f"Agent '{agent.agent_name}' has been paused.",
    )


# ── Unlock / Resume Agent ───────────────────────────────────────────────

@router.post("/{agent_id}/unlock", response_model=ControlResponse)
async def unlock_agent(
    agent_id: str,
    body: ControlAction,
    user: User = Depends(require_operator_access),
    db: AsyncSession = Depends(get_db),
):
    agent = await _get_user_agent(agent_id, user, db)
    previous = agent.status.value
    agent.status = AgentStatus.ACTIVE

    await dispatch_alert(
        db, AlertType.RESOLUTION, agent_id,
        f"Agent '{agent.agent_name}' unlocked and resumed: {body.reason}",
        RiskLevel.LOW, "AGENT_UNLOCKED",
        "Agent is now active. Monitor for further issues.",
    )

    await db.commit()

    return ControlResponse(
        agent_id=agent_id, agent_name=agent.agent_name,
        action="UNLOCK", previous_status=previous, new_status="ACTIVE",
        message=f"Agent '{agent.agent_name}' has been unlocked and is now active.",
    )


# ── Revoke a Tool Permission ────────────────────────────────────────────

class RevokeToolRequest(BaseModel):
    tool: str
    reason: str = ""


@router.post("/{agent_id}/revoke-tool", response_model=ControlResponse)
async def revoke_tool(
    agent_id: str,
    body: RevokeToolRequest,
    user: User = Depends(require_operator_access),
    db: AsyncSession = Depends(get_db),
):
    agent = await _get_user_agent(agent_id, user, db)

    if agent.allowed_tools and body.tool in agent.allowed_tools:
        agent.allowed_tools = [t for t in agent.allowed_tools if t != body.tool]

        violation = Violation(
            agent_id=agent_id,
            violation_type="TOOL_REVOKED",
            description=f"Tool '{body.tool}' revoked from '{agent.agent_name}'. Reason: {body.reason}",
            severity=RiskLevel.MEDIUM,
            action_taken="TOOL_REVOKED",
        )
        db.add(violation)
        await db.commit()

        return ControlResponse(
            agent_id=agent_id, agent_name=agent.agent_name,
            action="REVOKE_TOOL", previous_status=agent.status.value,
            new_status=agent.status.value,
            message=f"Tool '{body.tool}' has been revoked from '{agent.agent_name}'.",
        )
    else:
        raise HTTPException(400, f"Tool '{body.tool}' not in agent's allowed tools")


# ── Agent Status Check (for SDK heartbeat) ───────────────────────────────

class AgentStatusResponse(BaseModel):
    agent_id: str
    status: str
    should_kill: bool
    should_pause: bool


@router.get("/{agent_id}/status", response_model=AgentStatusResponse)
async def check_agent_status(
    agent_id: str,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    """SDK heartbeat — check if agent should continue, pause, or die."""
    from routers.api_keys import resolve_sdk_org_id
    import env_config
    sdk_org_id = await resolve_sdk_org_id(request, db, required_scope="agents:read")
    if not sdk_org_id and (env_config.IS_STRICT or os.getenv("REQUIRE_SDK_AUTH", "").lower() == "true"):
        # Also allow JWT Bearer token if present
        auth_hdr = request.headers.get("authorization", "").strip()
        if not auth_hdr.lower().startswith("bearer "):
            raise HTTPException(status_code=401, detail="API key required for SDK heartbeat")
        from auth import decode_token, assert_user_and_org_active
        try:
            payload = decode_token(auth_hdr[7:].strip())
            if payload.get("type") != "access" or not payload.get("sub"):
                raise HTTPException(status_code=401, detail="Invalid token")
            user = await db.get(User, payload["sub"])
            if not user:
                raise HTTPException(status_code=401, detail="User not found")
            await assert_user_and_org_active(user, db)
        except HTTPException:
            raise
        except Exception:
            raise HTTPException(status_code=401, detail="Invalid credentials")

    agent = await db.get(Agent, agent_id)
    if not agent:
        raise HTTPException(404, f"Agent '{agent_id}' not found")
    if sdk_org_id and sdk_org_id != "__legacy__" and agent.org_id and agent.org_id != sdk_org_id:
        raise HTTPException(403, "API key does not have access to this agent")

    return AgentStatusResponse(
        agent_id=agent_id,
        status=agent.status.value,
        should_kill=agent.status == AgentStatus.LOCKED,
        should_pause=agent.status == AgentStatus.DEACTIVATED,
    )
