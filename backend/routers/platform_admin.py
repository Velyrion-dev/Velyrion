"""Platform Admin Router — god-view & full lifecycle control over all orgs, users, sessions, keys, and agents.

Only accessible by users with UserRole.ADMIN (platform-level admin).
This is distinct from OrgRole.SUPER_ADMIN which is org-level.
Every mutating action is recorded in the immutable PlatformAuditLog table.
"""

import logging
from datetime import datetime
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from auth import require_role
from database import get_db
from models import (
    Agent,
    AgentGroup,
    AgentGroupAssignment,
    AgentGroupMember,
    AgentStatus,
    ApiKey,
    Invitation,
    McpServer,
    OrgAuditLog,
    Organization,
    OrgMembership,
    OrgRole,
    PlatformAuditLog,
    RefreshToken,
    User,
    UserRole,
    WebhookEndpoint,
)

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/admin", tags=["Platform Admin"])

# All endpoints require platform-level ADMIN role
ADMIN_DEP = Depends(require_role(UserRole.ADMIN))


# ── Helpers ──────────────────────────────────────────────────────────────────

def _record_platform_audit(
    db: AsyncSession,
    admin: User,
    action: str,
    target_type: str,
    target_id: str,
    target_label: str = "",
    details: str = "",
) -> None:
    db.add(PlatformAuditLog(
        actor_id=admin.user_id,
        actor_email=admin.email,
        action=action,
        target_type=target_type,
        target_id=target_id,
        target_label=target_label,
        details=details,
    ))


class SuspendRequest(BaseModel):
    reason: str = ""


class OrgPlanUpdate(BaseModel):
    plan: Optional[str] = None
    max_agents: Optional[int] = None
    max_members: Optional[int] = None


class MemberRoleAssignRequest(BaseModel):
    role: str


# ══════════════════════════════════════════════════════════════════════════════
#  PLATFORM STATS — Overview dashboard
# ══════════════════════════════════════════════════════════════════════════════

@router.get("/stats")
async def get_platform_stats(
    user: User = ADMIN_DEP,
    db: AsyncSession = Depends(get_db),
):
    """Get platform-wide statistics."""
    total_users = (await db.execute(select(func.count()).select_from(User))).scalar() or 0
    suspended_users = (await db.execute(
        select(func.count()).select_from(User).where(User.is_suspended == True)
    )).scalar() or 0
    total_orgs = (await db.execute(
        select(func.count()).select_from(Organization).where(Organization.deleted_at.is_(None))
    )).scalar() or 0
    suspended_orgs = (await db.execute(
        select(func.count()).select_from(Organization).where(Organization.is_suspended == True, Organization.deleted_at.is_(None))
    )).scalar() or 0
    archived_orgs = (await db.execute(
        select(func.count()).select_from(Organization).where(Organization.deleted_at.is_not(None))
    )).scalar() or 0
    total_agents = (await db.execute(select(func.count()).select_from(Agent))).scalar() or 0
    total_groups = (await db.execute(select(func.count()).select_from(AgentGroup))).scalar() or 0
    total_invitations = (await db.execute(
        select(func.count()).select_from(Invitation).where(Invitation.accepted == False)
    )).scalar() or 0
    active_agents = (await db.execute(
        select(func.count()).select_from(Agent).where(Agent.status == AgentStatus.ACTIVE)
    )).scalar() or 0
    locked_agents = (await db.execute(
        select(func.count()).select_from(Agent).where(Agent.status == AgentStatus.LOCKED)
    )).scalar() or 0

    return {
        "total_users": total_users,
        "suspended_users": suspended_users,
        "total_orgs": total_orgs,
        "suspended_orgs": suspended_orgs,
        "archived_orgs": archived_orgs,
        "total_agents": total_agents,
        "active_agents": active_agents,
        "locked_agents": locked_agents,
        "total_groups": total_groups,
        "pending_invitations": total_invitations,
    }


# ══════════════════════════════════════════════════════════════════════════════
#  USERS — View, suspend, force-logout & manage all platform users
# ══════════════════════════════════════════════════════════════════════════════

@router.get("/users")
async def list_all_users(
    limit: int = 200,
    user: User = ADMIN_DEP,
    db: AsyncSession = Depends(get_db),
):
    """List platform users with org memberships and active session counts (batched, no N+1)."""
    users = (await db.execute(
        select(User).order_by(User.created_at.desc()).limit(min(max(limit, 1), 500))
    )).scalars().all()

    user_ids = [u.user_id for u in users]
    memberships_map: dict[str, list[dict]] = {}
    session_counts: dict[str, int] = {}

    if user_ids:
        orgs = (await db.execute(select(Organization))).scalars().all()
        org_names = {o.org_id: o.name for o in orgs}

        memberships = (await db.execute(
            select(OrgMembership).where(OrgMembership.user_id.in_(user_ids))
        )).scalars().all()
        for m in memberships:
            role_val = m.role.value if hasattr(m.role, "value") else str(m.role)
            memberships_map.setdefault(m.user_id, []).append({
                "org_id": m.org_id,
                "name": org_names.get(m.org_id, "Unknown Org"),
                "role": role_val,
            })

        session_rows = (await db.execute(
            select(RefreshToken.user_id, func.count())
            .where(RefreshToken.user_id.in_(user_ids), RefreshToken.revoked == False)
            .group_by(RefreshToken.user_id)
        )).all()
        session_counts = {uid: cnt for uid, cnt in session_rows}

    return [
        {
            "user_id": u.user_id,
            "email": u.email,
            "name": u.name,
            "role": u.role.value if hasattr(u.role, "value") else str(u.role),
            "email_verified": u.email_verified,
            "is_suspended": bool(getattr(u, "is_suspended", False)),
            "suspended_reason": getattr(u, "suspended_reason", "") or "",
            "suspended_at": u.suspended_at.isoformat() if getattr(u, "suspended_at", None) else "",
            "active_sessions": session_counts.get(u.user_id, 0),
            "avatar_url": u.avatar_url or "",
            "google_id": bool(u.google_id),
            "created_at": u.created_at.isoformat() if u.created_at else "",
            "last_login": u.last_login.isoformat() if u.last_login else "",
            "orgs": memberships_map.get(u.user_id, []),
        }
        for u in users
    ]


@router.patch("/users/{user_id}/role")
async def change_user_platform_role(
    user_id: str,
    role: str,
    admin: User = ADMIN_DEP,
    db: AsyncSession = Depends(get_db),
):
    """Change a user's platform-level role."""
    target = await db.get(User, user_id)
    if not target:
        raise HTTPException(404, "User not found")
    if user_id == admin.user_id:
        raise HTTPException(400, "Cannot change your own role")

    try:
        new_role = UserRole(role)
    except ValueError:
        raise HTTPException(400, f"Invalid role: {role}. Valid: {[r.value for r in UserRole]}")

    old_role = target.role.value if hasattr(target.role, "value") else str(target.role)
    target.role = new_role
    _record_platform_audit(
        db, admin, "USER_ROLE_CHANGE", "user", target.user_id, target.email,
        f"Platform role changed from {old_role} to {new_role.value}",
    )
    await db.commit()
    return {"message": f"User {target.email} role changed from {old_role} to {new_role.value}"}


@router.post("/users/{user_id}/suspend")
async def suspend_user(
    user_id: str,
    req: SuspendRequest,
    admin: User = ADMIN_DEP,
    db: AsyncSession = Depends(get_db),
):
    """Suspend a user account and immediately revoke all active refresh tokens."""
    if user_id == admin.user_id:
        raise HTTPException(400, "Cannot suspend yourself")
    target = await db.get(User, user_id)
    if not target:
        raise HTTPException(404, "User not found")

    reason = (req.reason or "").strip()[:255] or "Suspended by platform administrator."
    target.is_suspended = True
    target.suspended_at = datetime.utcnow()
    target.suspended_reason = reason

    revoked = await db.execute(
        update(RefreshToken)
        .where(RefreshToken.user_id == user_id, RefreshToken.revoked == False)
        .values(revoked=True)
    )
    revoked_count = revoked.rowcount or 0
    _record_platform_audit(
        db, admin, "USER_SUSPEND", "user", target.user_id, target.email,
        f"Suspended user ({revoked_count} session(s) revoked). Reason: {reason}",
    )
    await db.commit()
    return {"message": f"User {target.email} suspended", "sessions_revoked": revoked_count}


@router.post("/users/{user_id}/unsuspend")
async def unsuspend_user(
    user_id: str,
    admin: User = ADMIN_DEP,
    db: AsyncSession = Depends(get_db),
):
    """Reactivate a suspended user account."""
    target = await db.get(User, user_id)
    if not target:
        raise HTTPException(404, "User not found")

    target.is_suspended = False
    target.suspended_at = None
    target.suspended_reason = ""
    _record_platform_audit(
        db, admin, "USER_REACTIVATE", "user", target.user_id, target.email,
        "Reactivated suspended user account",
    )
    await db.commit()
    return {"message": f"User {target.email} reactivated"}


@router.get("/users/{user_id}/sessions")
async def list_user_sessions(
    user_id: str,
    admin: User = ADMIN_DEP,
    db: AsyncSession = Depends(get_db),
):
    """List active refresh-token sessions for a user (never returns raw token strings)."""
    target = await db.get(User, user_id)
    if not target:
        raise HTTPException(404, "User not found")
    rows = (await db.execute(
        select(RefreshToken)
        .where(RefreshToken.user_id == user_id, RefreshToken.revoked == False)
        .order_by(RefreshToken.created_at.desc())
    )).scalars().all()
    return [
        {
            "token_id": r.token_id,
            "created_at": r.created_at.isoformat() if r.created_at else "",
            "expires_at": r.expires_at.isoformat() if r.expires_at else "",
        }
        for r in rows
    ]


@router.delete("/users/{user_id}/sessions/{token_id}")
async def revoke_single_user_session(
    user_id: str,
    token_id: str,
    admin: User = ADMIN_DEP,
    db: AsyncSession = Depends(get_db),
):
    """Revoke one specific active refresh-token session."""
    target = await db.get(User, user_id)
    if not target:
        raise HTTPException(404, "User not found")
    row = await db.get(RefreshToken, token_id)
    if not row or row.user_id != user_id:
        raise HTTPException(404, "Session not found")
    row.revoked = True
    _record_platform_audit(
        db, admin, "USER_REVOKE_SESSION", "user", target.user_id, target.email,
        f"Revoked session {token_id[:8]} for {target.email}",
    )
    await db.commit()
    return {"message": f"Session revoked for {target.email}", "token_id": token_id}


@router.post("/users/{user_id}/revoke-sessions")
async def revoke_user_sessions(
    user_id: str,
    admin: User = ADMIN_DEP,
    db: AsyncSession = Depends(get_db),
):
    """Force-logout a user by revoking all active refresh tokens."""
    target = await db.get(User, user_id)
    if not target:
        raise HTTPException(404, "User not found")

    res = await db.execute(
        update(RefreshToken)
        .where(RefreshToken.user_id == user_id, RefreshToken.revoked == False)
        .values(revoked=True)
    )
    revoked_count = res.rowcount or 0
    _record_platform_audit(
        db, admin, "USER_REVOKE_SESSIONS", "user", target.user_id, target.email,
        f"Force-revoked {revoked_count} active refresh token(s)",
    )
    await db.commit()
    return {"message": f"Revoked {revoked_count} session(s) for {target.email}", "sessions_revoked": revoked_count}


@router.delete("/users/{user_id}")
async def delete_user(
    user_id: str,
    admin: User = ADMIN_DEP,
    db: AsyncSession = Depends(get_db),
):
    """Delete a user from the platform. Cannot delete yourself."""
    if user_id == admin.user_id:
        raise HTTPException(400, "Cannot delete yourself")

    target = await db.get(User, user_id)
    if not target:
        raise HTTPException(404, "User not found")

    memberships = (await db.execute(
        select(OrgMembership).where(OrgMembership.user_id == user_id)
    )).scalars().all()
    for m in memberships:
        role_val = m.role.value if hasattr(m.role, "value") else str(m.role)
        if role_val == "SUPER_ADMIN":
            org = await db.get(Organization, m.org_id)
            raise HTTPException(
                400,
                f"User is the owner of org '{org.name if org else m.org_id}'. Transfer ownership first.",
            )
        await db.delete(m)

    group_memberships = (await db.execute(
        select(AgentGroupMember).where(AgentGroupMember.user_id == user_id)
    )).scalars().all()
    for gm in group_memberships:
        await db.delete(gm)

    await db.execute(
        update(RefreshToken).where(RefreshToken.user_id == user_id).values(revoked=True)
    )

    email = target.email
    _record_platform_audit(
        db, admin, "USER_DELETE", "user", target.user_id, email,
        f"Permanently deleted user account {email}",
    )
    await db.delete(target)
    await db.commit()
    logger.info(f"Platform admin {admin.email} deleted user {email}")
    return {"message": f"User {email} deleted"}


# ══════════════════════════════════════════════════════════════════════════════
#  ORGANIZATIONS — View, suspend, manage members/keys & limits
# ══════════════════════════════════════════════════════════════════════════════

@router.get("/orgs")
async def list_all_orgs(
    limit: int = 200,
    include_deleted: bool = False,
    user: User = ADMIN_DEP,
    db: AsyncSession = Depends(get_db),
):
    """List organizations with member/agent/group/API-key counts (batched, no N+1)."""
    stmt = select(Organization).order_by(Organization.created_at.desc()).limit(min(max(limit, 1), 500))
    if not include_deleted:
        stmt = stmt.where(Organization.deleted_at.is_(None))
    orgs = (await db.execute(stmt)).scalars().all()

    org_ids = [o.org_id for o in orgs]
    member_counts: dict[str, int] = {}
    agent_counts: dict[str, int] = {}
    group_counts: dict[str, int] = {}
    key_counts: dict[str, int] = {}
    owner_emails: dict[str, str] = {}

    if org_ids:
        member_counts = dict((await db.execute(
            select(OrgMembership.org_id, func.count()).where(OrgMembership.org_id.in_(org_ids)).group_by(OrgMembership.org_id)
        )).all())
        agent_counts = dict((await db.execute(
            select(Agent.org_id, func.count()).where(Agent.org_id.in_(org_ids)).group_by(Agent.org_id)
        )).all())
        group_counts = dict((await db.execute(
            select(AgentGroup.org_id, func.count()).where(AgentGroup.org_id.in_(org_ids)).group_by(AgentGroup.org_id)
        )).all())
        key_counts = dict((await db.execute(
            select(ApiKey.org_id, func.count()).where(ApiKey.org_id.in_(org_ids), ApiKey.active == True).group_by(ApiKey.org_id)
        )).all())
        owner_ids = list({o.created_by for o in orgs if o.created_by})
        if owner_ids:
            owners = (await db.execute(select(User).where(User.user_id.in_(owner_ids)))).scalars().all()
            owner_emails = {u.user_id: u.email for u in owners}

    return [
        {
            "org_id": org.org_id,
            "name": org.name,
            "slug": org.slug,
            "plan": org.plan,
            "max_agents": org.max_agents,
            "max_members": org.max_members,
            "is_suspended": bool(getattr(org, "is_suspended", False)),
            "suspended_reason": getattr(org, "suspended_reason", "") or "",
            "suspended_at": org.suspended_at.isoformat() if getattr(org, "suspended_at", None) else "",
            "deleted_at": org.deleted_at.isoformat() if getattr(org, "deleted_at", None) else "",
            "member_count": member_counts.get(org.org_id, 0),
            "agent_count": agent_counts.get(org.org_id, 0),
            "group_count": group_counts.get(org.org_id, 0),
            "active_api_keys": key_counts.get(org.org_id, 0),
            "owner_email": owner_emails.get(org.created_by, "unknown"),
            "created_at": org.created_at.isoformat() if org.created_at else "",
        }
        for org in orgs
    ]


@router.get("/orgs/{org_id}")
async def get_org_detail(
    org_id: str,
    user: User = ADMIN_DEP,
    db: AsyncSession = Depends(get_db),
):
    """Get detailed org info including all members, agents, and groups."""
    org = await db.get(Organization, org_id)
    if not org:
        raise HTTPException(404, "Organization not found")

    members_result = await db.execute(select(OrgMembership).where(OrgMembership.org_id == org_id))
    members = []
    for m in members_result.scalars().all():
        u = await db.get(User, m.user_id)
        if u:
            members.append({
                "user_id": u.user_id,
                "email": u.email,
                "name": u.name,
                "role": m.role.value if hasattr(m.role, "value") else str(m.role),
                "joined_at": m.joined_at.isoformat() if m.joined_at else "",
            })

    agents_result = await db.execute(select(Agent).where(Agent.org_id == org_id))
    agents = [
        {
            "agent_id": a.agent_id,
            "agent_name": a.agent_name,
            "department": a.department,
            "status": a.status.value if hasattr(a.status, "value") else str(a.status),
            "total_violations": a.total_violations,
            "total_cost_usd": a.total_cost_usd,
        }
        for a in agents_result.scalars().all()
    ]

    groups_result = await db.execute(select(AgentGroup).where(AgentGroup.org_id == org_id))
    groups = []
    for g in groups_result.scalars().all():
        agent_cnt = (await db.execute(
            select(func.count()).select_from(AgentGroupAssignment).where(AgentGroupAssignment.group_id == g.group_id)
        )).scalar() or 0
        member_cnt = (await db.execute(
            select(func.count()).select_from(AgentGroupMember).where(AgentGroupMember.group_id == g.group_id)
        )).scalar() or 0
        groups.append({
            "group_id": g.group_id,
            "name": g.name,
            "description": g.description or "",
            "agent_count": agent_cnt,
            "member_count": member_cnt,
        })

    return {
        "org_id": org.org_id,
        "name": org.name,
        "slug": org.slug,
        "plan": org.plan,
        "max_agents": org.max_agents,
        "max_members": org.max_members,
        "is_suspended": bool(getattr(org, "is_suspended", False)),
        "suspended_reason": getattr(org, "suspended_reason", "") or "",
        "created_at": org.created_at.isoformat() if org.created_at else "",
        "members": members,
        "agents": agents,
        "groups": groups,
    }


@router.patch("/orgs/{org_id}")
async def update_org(
    org_id: str,
    req: OrgPlanUpdate,
    admin: User = ADMIN_DEP,
    db: AsyncSession = Depends(get_db),
):
    """Update org plan/limits. Platform admin only."""
    org = await db.get(Organization, org_id)
    if not org:
        raise HTTPException(404, "Organization not found")

    changes = []
    if req.plan is not None:
        if req.plan not in ("free", "pro", "enterprise"):
            raise HTTPException(400, "Invalid plan. Valid: free, pro, enterprise")
        changes.append(f"plan={org.plan}->{req.plan}")
        org.plan = req.plan
    if req.max_agents is not None:
        val = max(1, req.max_agents)
        changes.append(f"max_agents={org.max_agents}->{val}")
        org.max_agents = val
    if req.max_members is not None:
        val = max(1, req.max_members)
        changes.append(f"max_members={org.max_members}->{val}")
        org.max_members = val

    _record_platform_audit(
        db, admin, "ORG_UPDATE_PLAN", "org", org.org_id, org.name,
        ", ".join(changes) or "No changes",
    )
    await db.commit()
    return {"message": f"Organization '{org.name}' updated", "plan": org.plan, "max_agents": org.max_agents, "max_members": org.max_members}


@router.post("/orgs/{org_id}/suspend")
async def suspend_org(
    org_id: str,
    req: SuspendRequest,
    admin: User = ADMIN_DEP,
    db: AsyncSession = Depends(get_db),
):
    """Suspend an organization — immediately blocks non-admin JWT access and SDK API keys."""
    org = await db.get(Organization, org_id)
    if not org:
        raise HTTPException(404, "Organization not found")

    reason = (req.reason or "").strip()[:255] or "Suspended by platform administrator."
    org.is_suspended = True
    org.suspended_at = datetime.utcnow()
    org.suspended_reason = reason

    _record_platform_audit(
        db, admin, "ORG_SUSPEND", "org", org.org_id, org.name,
        f"Suspended organization. Reason: {reason}",
    )
    await db.commit()
    return {"message": f"Organization '{org.name}' suspended"}


@router.post("/orgs/{org_id}/unsuspend")
async def unsuspend_org(
    org_id: str,
    admin: User = ADMIN_DEP,
    db: AsyncSession = Depends(get_db),
):
    """Reactivate a suspended organization."""
    org = await db.get(Organization, org_id)
    if not org:
        raise HTTPException(404, "Organization not found")

    org.is_suspended = False
    org.suspended_at = None
    org.suspended_reason = ""
    _record_platform_audit(
        db, admin, "ORG_REACTIVATE", "org", org.org_id, org.name,
        "Reactivated suspended organization",
    )
    await db.commit()
    return {"message": f"Organization '{org.name}' reactivated"}


@router.get("/orgs/{org_id}/api-keys")
async def list_org_api_keys(
    org_id: str,
    admin: User = ADMIN_DEP,
    db: AsyncSession = Depends(get_db),
):
    """List org API keys (prefix/metadata only — never returns hashes or secrets)."""
    org = await db.get(Organization, org_id)
    if not org:
        raise HTTPException(404, "Organization not found")
    rows = (await db.execute(
        select(ApiKey).where(ApiKey.org_id == org_id).order_by(ApiKey.created_at.desc())
    )).scalars().all()
    return [
        {
            "key_id": k.key_id,
            "name": k.name,
            "key_prefix": k.key_prefix,
            "active": bool(k.active),
            "last_used_at": k.last_used_at.isoformat() if k.last_used_at else "",
            "created_at": k.created_at.isoformat() if k.created_at else "",
        }
        for k in rows
    ]


@router.delete("/orgs/{org_id}/api-keys/{key_id}")
async def revoke_single_org_api_key(
    org_id: str,
    key_id: str,
    admin: User = ADMIN_DEP,
    db: AsyncSession = Depends(get_db),
):
    """Revoke one specific API key belonging to an organization."""
    org = await db.get(Organization, org_id)
    if not org:
        raise HTTPException(404, "Organization not found")
    key = await db.get(ApiKey, key_id)
    if not key or key.org_id != org_id:
        raise HTTPException(404, "API key not found")
    key.active = False
    _record_platform_audit(
        db, admin, "ORG_REVOKE_KEY", "org", org.org_id, org.name,
        f"Revoked API key '{key.name}' ({key.key_prefix})",
    )
    await db.commit()
    return {"message": f"API key '{key.name}' revoked", "key_id": key_id}


@router.post("/orgs/{org_id}/revoke-api-keys")
async def revoke_org_api_keys(
    org_id: str,
    admin: User = ADMIN_DEP,
    db: AsyncSession = Depends(get_db),
):
    """Immediately disable all active vlr_sk_ API keys belonging to an organization."""
    org = await db.get(Organization, org_id)
    if not org:
        raise HTTPException(404, "Organization not found")

    res = await db.execute(
        update(ApiKey)
        .where(ApiKey.org_id == org_id, ApiKey.active == True)
        .values(active=False)
    )
    revoked_count = res.rowcount or 0
    _record_platform_audit(
        db, admin, "ORG_REVOKE_KEYS", "org", org.org_id, org.name,
        f"Revoked {revoked_count} active API key(s)",
    )
    await db.commit()
    return {"message": f"Revoked {revoked_count} API key(s) for '{org.name}'", "keys_revoked": revoked_count}


@router.put("/orgs/{org_id}/members/{user_id}/role")
async def assign_org_member_role(
    org_id: str,
    user_id: str,
    req: MemberRoleAssignRequest,
    admin: User = ADMIN_DEP,
    db: AsyncSession = Depends(get_db),
):
    """Add an existing user (including orphan accounts) to an org or change their org role."""
    org = await db.get(Organization, org_id)
    if not org:
        raise HTTPException(404, "Organization not found")
    target = await db.get(User, user_id)
    if not target:
        raise HTTPException(404, "User not found")

    try:
        new_role = OrgRole(req.role.upper())
    except ValueError:
        raise HTTPException(400, f"Invalid org role: {req.role}. Valid: {[r.value for r in OrgRole]}")

    existing = (await db.execute(
        select(OrgMembership).where(OrgMembership.org_id == org_id, OrgMembership.user_id == user_id)
    )).scalar_one_or_none()
    if existing:
        old_role = existing.role.value if hasattr(existing.role, "value") else str(existing.role)
        existing.role = new_role
        detail = f"Updated {target.email} org role {old_role} -> {new_role.value}"
    else:
        db.add(OrgMembership(
            org_id=org_id,
            user_id=user_id,
            role=new_role,
            invited_by=admin.user_id,
        ))
        if not target.active_org_id:
            target.active_org_id = org_id
        detail = f"Assigned {target.email} to org as {new_role.value}"

    _record_platform_audit(db, admin, "ORG_MEMBER_SET_ROLE", "org", org.org_id, org.name, detail)
    await db.commit()
    return {"message": detail}


@router.delete("/orgs/{org_id}/members/{user_id}")
async def remove_org_member(
    org_id: str,
    user_id: str,
    admin: User = ADMIN_DEP,
    db: AsyncSession = Depends(get_db),
):
    """Remove a user from an organization (platform admin override)."""
    org = await db.get(Organization, org_id)
    if not org:
        raise HTTPException(404, "Organization not found")
    target = await db.get(User, user_id)
    target_email = target.email if target else user_id

    existing = (await db.execute(
        select(OrgMembership).where(OrgMembership.org_id == org_id, OrgMembership.user_id == user_id)
    )).scalar_one_or_none()
    if not existing:
        raise HTTPException(404, "Membership not found")

    await db.delete(existing)
    if target and target.active_org_id == org_id:
        other = (await db.execute(
            select(OrgMembership.org_id).where(OrgMembership.user_id == user_id, OrgMembership.org_id != org_id)
        )).scalars().first()
        target.active_org_id = other

    _record_platform_audit(
        db, admin, "ORG_MEMBER_REMOVE", "org", org.org_id, org.name,
        f"Removed {target_email} from organization",
    )
    await db.commit()
    return {"message": f"Removed {target_email} from '{org.name}'"}


@router.post("/orgs/{org_id}/restore")
async def restore_org(
    org_id: str,
    admin: User = ADMIN_DEP,
    db: AsyncSession = Depends(get_db),
):
    """Restore a soft-deleted (archived) organization."""
    org = await db.get(Organization, org_id)
    if not org:
        raise HTTPException(404, "Organization not found")
    org.deleted_at = None
    org.deleted_by = None
    org.is_suspended = False
    org.suspended_at = None
    org.suspended_reason = ""
    _record_platform_audit(
        db, admin, "ORG_RESTORE", "org", org.org_id, org.name,
        f"Restored archived organization '{org.name}'",
    )
    await db.commit()
    return {"message": f"Organization '{org.name}' restored"}


@router.delete("/orgs/{org_id}")
async def delete_org(
    org_id: str,
    permanent: bool = False,
    admin: User = ADMIN_DEP,
    db: AsyncSession = Depends(get_db),
):
    """
    Archive (soft-delete) an organization by default so it can be restored during retention.
    Always disables active API keys, webhooks, and MCP servers immediately.
    Pass ?permanent=true only for irreversible hard purge.
    """
    org = await db.get(Organization, org_id)
    if not org:
        raise HTTPException(404, "Organization not found")

    org_name = org.name

    # Immediately neutralize credentials and outbound connectors so nothing dangles active
    await db.execute(update(ApiKey).where(ApiKey.org_id == org_id).values(active=False))
    await db.execute(update(WebhookEndpoint).where(WebhookEndpoint.org_id == org_id).values(enabled=False))
    await db.execute(update(McpServer).where(McpServer.org_id == org_id).values(enabled=False))

    if not permanent:
        org.deleted_at = datetime.utcnow()
        org.deleted_by = admin.user_id
        org.is_suspended = True
        org.suspended_at = org.deleted_at
        org.suspended_reason = "Organization archived / scheduled for deletion."
        _record_platform_audit(
            db, admin, "ORG_ARCHIVE", "org", org_id, org_name,
            f"Archived (soft-deleted) organization '{org_name}' (disabled API keys/webhooks/MCP servers)",
        )
        await db.commit()
        logger.info(f"Platform admin {admin.email} archived org '{org_name}'")
        return {"message": f"Organization '{org_name}' archived (recoverable)", "archived": True}

    groups = (await db.execute(select(AgentGroup).where(AgentGroup.org_id == org_id))).scalars().all()
    for g in groups:
        for a in (await db.execute(select(AgentGroupAssignment).where(AgentGroupAssignment.group_id == g.group_id))).scalars().all():
            await db.delete(a)
        for m in (await db.execute(select(AgentGroupMember).where(AgentGroupMember.group_id == g.group_id))).scalars().all():
            await db.delete(m)
        await db.delete(g)

    for m in (await db.execute(select(OrgMembership).where(OrgMembership.org_id == org_id))).scalars().all():
        await db.delete(m)
    for i in (await db.execute(select(Invitation).where(Invitation.org_id == org_id))).scalars().all():
        await db.delete(i)
    for l in (await db.execute(select(OrgAuditLog).where(OrgAuditLog.org_id == org_id))).scalars().all():
        await db.delete(l)
    for a in (await db.execute(select(Agent).where(Agent.org_id == org_id))).scalars().all():
        a.org_id = None

    _record_platform_audit(
        db, admin, "ORG_DELETE", "org", org_id, org_name,
        f"Permanently deleted organization '{org_name}' (disabled API keys/webhooks/MCP servers, unlinked agents)",
    )
    await db.delete(org)
    await db.commit()
    logger.info(f"Platform admin {admin.email} permanently deleted org '{org_name}'")
    return {"message": f"Organization '{org_name}' permanently deleted", "archived": False}


# ══════════════════════════════════════════════════════════════════════════════
#  AUDIT — Org & Platform-admin audit logs
# ══════════════════════════════════════════════════════════════════════════════

@router.get("/audit-log")
async def get_platform_audit_log(
    limit: int = 100,
    user: User = ADMIN_DEP,
    db: AsyncSession = Depends(get_db),
):
    """Get tenant OrgAuditLog events across ALL organizations (batched lookup)."""
    logs = (await db.execute(
        select(OrgAuditLog).order_by(OrgAuditLog.created_at.desc()).limit(min(max(limit, 1), 500))
    )).scalars().all()

    org_ids = list({l.org_id for l in logs if l.org_id})
    org_names: dict[str, str] = {}
    if org_ids:
        orgs = (await db.execute(select(Organization).where(Organization.org_id.in_(org_ids)))).scalars().all()
        org_names = {o.org_id: o.name for o in orgs}

    return [
        {
            "log_id": l.log_id,
            "org_name": org_names.get(l.org_id, "Deleted Org"),
            "action": l.action,
            "actor_email": l.actor_email,
            "target_email": l.target_email or "",
            "details": l.details or "",
            "created_at": l.created_at.isoformat() if l.created_at else "",
        }
        for l in logs
    ]


@router.get("/platform-audit-log")
async def get_internal_platform_audit_log(
    limit: int = 100,
    user: User = ADMIN_DEP,
    db: AsyncSession = Depends(get_db),
):
    """Get immutable internal platform-admin action trail (suspensions, revocations, role/plan changes)."""
    logs = (await db.execute(
        select(PlatformAuditLog).order_by(PlatformAuditLog.created_at.desc()).limit(min(max(limit, 1), 500))
    )).scalars().all()

    return [
        {
            "log_id": l.log_id,
            "action": l.action,
            "actor_email": l.actor_email,
            "target_type": l.target_type,
            "target_id": l.target_id,
            "target_label": l.target_label,
            "details": l.details or "",
            "created_at": l.created_at.isoformat() if l.created_at else "",
        }
        for l in logs
    ]
