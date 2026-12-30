"""Approvals Router — human-in-the-loop approval queue (auth-protected, user-scoped)."""

from datetime import datetime
from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from database import get_db
from models import ApprovalRequest, ApprovalStatus, AlertType, RiskLevel, Agent, User
from schemas import ApprovalRequestResponse, ApprovalDecision
from auth import get_current_user, decode_token
from engines.alert_engine import dispatch_alert
from routers.api_keys import resolve_sdk_org_id
from routers.user_scope import get_user_agent_ids, get_user_org_id, require_operator_access

router = APIRouter(prefix="/api/approvals", tags=["approvals"])


@router.get("", response_model=list[ApprovalRequestResponse])
async def list_approvals(
    status: str | None = None,
    agent_id: str | None = None,
    limit: int = 50,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    agent_ids = await get_user_agent_ids(user, db)
    if not agent_ids:
        return []
    stmt = (
        select(ApprovalRequest)
        .where(ApprovalRequest.agent_id.in_(agent_ids))
        .order_by(ApprovalRequest.timestamp.desc())
        .limit(limit)
    )
    if status:
        stmt = stmt.where(ApprovalRequest.status == status)
    if agent_id:
        stmt = stmt.where(ApprovalRequest.agent_id == agent_id)
    result = await db.execute(stmt)
    return result.scalars().all()


@router.get("/{request_id}/status")
async def get_approval_status(
    request_id: str,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    """Agent- and operator-callable HITL approval status polling endpoint (x-api-key, workload JWT, or Bearer user JWT)."""
    caller_org_id = await resolve_sdk_org_id(request, db, required_scope="approvals:read")
    caller_user: User | None = None
    if not caller_org_id:
        auth_hdr = request.headers.get("authorization", "").strip()
        if not auth_hdr.lower().startswith("bearer "):
            raise HTTPException(status_code=401, detail="Authentication required")
        token = auth_hdr[7:].strip()
        try:
            payload = decode_token(token)
        except Exception:
            raise HTTPException(status_code=401, detail="Invalid or expired token")
        from auth import assert_org_active, assert_user_and_org_active
        if payload.get("type") == "workload" and payload.get("org_id"):
            caller_org_id = str(payload["org_id"])
            await assert_org_active(caller_org_id, db)
        elif payload.get("type") == "access" and payload.get("sub"):
            caller_user = await db.get(User, payload["sub"])
            if not caller_user:
                raise HTTPException(status_code=401, detail="User not found")
            await assert_user_and_org_active(caller_user, db)
            caller_org_id = await get_user_org_id(caller_user, db)
        else:
            raise HTTPException(status_code=401, detail="Invalid credentials")

    req = await db.get(ApprovalRequest, request_id)
    if not req:
        raise HTTPException(status_code=404, detail="Approval request not found")

    if caller_user is not None:
        allowed_ids = await get_user_agent_ids(caller_user, db)
        if req.agent_id not in allowed_ids:
            raise HTTPException(status_code=404, detail="Approval request not found")
    elif caller_org_id and caller_org_id != "__legacy__":
        agent = await db.get(Agent, req.agent_id)
        if not agent or agent.org_id != caller_org_id:
            raise HTTPException(status_code=404, detail="Approval request not found")

    status_val = req.status.value if hasattr(req.status, "value") else str(req.status)
    return {
        "request_id": req.request_id,
        "agent_id": req.agent_id,
        "status": status_val,
        "decided": status_val != ApprovalStatus.PENDING.value,
        "approved": status_val == ApprovalStatus.APPROVED.value,
        "reviewed_by": req.reviewed_by,
        "reviewed_at": req.reviewed_at.isoformat() if req.reviewed_at else None,
        "task_description": req.task_description,
    }


@router.post("/{request_id}/approve")
async def approve_request(
    request_id: str,
    decision: ApprovalDecision = ApprovalDecision(),
    user: User = Depends(require_operator_access),
    db: AsyncSession = Depends(get_db),
):
    agent_ids = await get_user_agent_ids(user, db)
    req = await db.get(ApprovalRequest, request_id)
    if not req or req.agent_id not in agent_ids:
        raise HTTPException(status_code=404, detail="Approval request not found")
    if req.status != ApprovalStatus.PENDING:
        raise HTTPException(status_code=400, detail=f"Request already {req.status}")
    req.status = ApprovalStatus.APPROVED
    req.reviewed_by = user.email
    req.reviewed_at = datetime.utcnow()
    await dispatch_alert(
        db,
        AlertType.RESOLUTION,
        req.agent_id,
        f"HITL request {request_id} APPROVED by {user.email}: {req.task_description}",
        RiskLevel.LOW,
        "APPROVED",
        "Paused workflow cleared to resume",
    )
    await db.commit()
    return {"status": "approved", "request_id": request_id}


@router.post("/{request_id}/reject")
async def reject_request(
    request_id: str,
    decision: ApprovalDecision = ApprovalDecision(),
    user: User = Depends(require_operator_access),
    db: AsyncSession = Depends(get_db),
):
    agent_ids = await get_user_agent_ids(user, db)
    req = await db.get(ApprovalRequest, request_id)
    if not req or req.agent_id not in agent_ids:
        raise HTTPException(status_code=404, detail="Approval request not found")
    if req.status != ApprovalStatus.PENDING:
        raise HTTPException(status_code=400, detail=f"Request already {req.status}")
    req.status = ApprovalStatus.REJECTED
    req.reviewed_by = user.email
    req.reviewed_at = datetime.utcnow()
    await dispatch_alert(
        db,
        AlertType.RESOLUTION,
        req.agent_id,
        f"HITL request {request_id} REJECTED by {user.email}: {req.task_description}",
        RiskLevel.MEDIUM,
        "REJECTED",
        "Abort paused workflow action",
    )
    await db.commit()
    return {"status": "rejected", "request_id": request_id}
