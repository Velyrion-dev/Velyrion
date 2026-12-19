"""Shared helpers for org-scoped data access across routers."""

from fastapi import Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from models import (
    Agent, User, Organization, OrgMembership, OrgRole,
    AgentGroup, AgentGroupMember, AgentGroupAssignment,
)
from database import get_db


async def get_user_membership(user: User, db: AsyncSession) -> OrgMembership | None:
    """Get the user's active organization membership (reuses single-request prefetch if present)."""
    if getattr(user, "_prefetched_membership_loaded", False):
        return getattr(user, "_prefetched_membership", None)

    # If user has an active org set, use that
    if user.active_org_id:
        result = await db.execute(
            select(OrgMembership).where(
                OrgMembership.user_id == user.user_id,
                OrgMembership.org_id == user.active_org_id,
            )
        )
        membership = result.scalars().first()
        if membership:
            setattr(user, "_prefetched_membership", membership)
            setattr(user, "_prefetched_membership_loaded", True)
            return membership

    # Fallback: return first membership
    result = await db.execute(
        select(OrgMembership).where(OrgMembership.user_id == user.user_id)
    )
    membership = result.scalars().first()
    setattr(user, "_prefetched_membership", membership)
    setattr(user, "_prefetched_membership_loaded", True)
    return membership


async def get_admin_org_id_if_full_access(user: User, db: AsyncSession) -> str | None:
    """Return org_id if user is SUPER_ADMIN/ADMIN (sees every agent in org without listing IDs first)."""
    membership = await get_user_membership(user, db)
    if not membership:
        return None
    role_val = membership.role.value if hasattr(membership.role, "value") else str(membership.role)
    if role_val in (OrgRole.SUPER_ADMIN.value, OrgRole.ADMIN.value):
        return membership.org_id
    return None


async def get_user_org(user: User, db: AsyncSession) -> Organization | None:
    """Get the user's active organization."""
    membership = await get_user_membership(user, db)
    if not membership:
        return None
    org = await db.get(Organization, membership.org_id)
    return org


async def get_user_org_id(user: User, db: AsyncSession) -> str | None:
    """Get the user's org_id (or None if not in any org)."""
    membership = await get_user_membership(user, db)
    return membership.org_id if membership else None


async def get_user_org_role(user: User, db: AsyncSession) -> OrgRole | None:
    """Get the user's role within their organization."""
    membership = await get_user_membership(user, db)
    if not membership:
        return None
    # Normalize to OrgRole enum
    role_val = membership.role.value if hasattr(membership.role, "value") else str(membership.role)
    try:
        return OrgRole(role_val)
    except ValueError:
        return None


async def get_org_agent_ids(user: User, db: AsyncSession) -> list[str]:
    """
    Get agent_ids visible to this user based on org role + group membership.

    - SUPER_ADMIN / ADMIN: see ALL org agents
    - OPERATOR / VIEWER: see only agents in their assigned groups
    - No org: fallback to user's own agents (backward compat)
    """
    # Single membership lookup (previously queried org_memberships twice per request)
    membership = await get_user_membership(user, db)
    if not membership:
        # Fallback: return user's own agents (backward compat)
        result = await db.execute(
            select(Agent.agent_id).where(Agent.owner_id == user.user_id)
        )
        return [row[0] for row in result.all()]

    org_id = membership.org_id
    role_val = membership.role.value if hasattr(membership.role, "value") else str(membership.role)
    try:
        org_role = OrgRole(role_val)
    except ValueError:
        org_role = None

    # SUPER_ADMIN and ADMIN see ALL org agents
    if org_role in (OrgRole.SUPER_ADMIN, OrgRole.ADMIN):
        result = await db.execute(
            select(Agent.agent_id).where(Agent.org_id == org_id)
        )
        return [row[0] for row in result.all()]

    # OPERATOR and VIEWER: only agents in their assigned groups
    # 1. Find groups the user belongs to
    group_result = await db.execute(
        select(AgentGroupMember.group_id).where(
            AgentGroupMember.user_id == user.user_id
        )
    )
    user_group_ids = [row[0] for row in group_result.all()]

    if not user_group_ids:
        return []  # Not in any group → sees nothing

    # 2. Find agents assigned to those groups (within this org)
    agent_result = await db.execute(
        select(AgentGroupAssignment.agent_id).where(
            AgentGroupAssignment.group_id.in_(user_group_ids)
        )
    )
    group_agent_ids = list(set(row[0] for row in agent_result.all()))

    # 3. Filter to only agents that actually belong to this org
    if group_agent_ids:
        valid_result = await db.execute(
            select(Agent.agent_id).where(
                Agent.agent_id.in_(group_agent_ids),
                Agent.org_id == org_id,
            )
        )
        return [row[0] for row in valid_result.all()]

    return []


# Backward compatibility alias
async def get_user_agent_ids(user: User, db: AsyncSession) -> list[str]:
    """DEPRECATED: Use get_org_agent_ids instead. Kept for backward compat."""
    return await get_org_agent_ids(user, db)


def require_org_role(*roles: OrgRole):
    """
    Dependency factory: require the user has one of the specified org roles.

    Usage:
        @router.post("/admin-action")
        async def admin_only(user: User = Depends(require_org_role(OrgRole.SUPER_ADMIN))):
            ...
    """
    from auth import get_current_user

    async def _check(
        user: User = Depends(get_current_user),
        db: AsyncSession = Depends(get_db),
    ) -> User:
        membership = await get_user_membership(user, db)
        if not membership:
            raise HTTPException(
                status_code=403,
                detail="You are not a member of any organization.",
            )

        member_role = membership.role.value if hasattr(membership.role, "value") else str(membership.role)
        allowed = [r.value if hasattr(r, "value") else str(r) for r in roles]
        if member_role not in allowed:
            raise HTTPException(
                status_code=403,
                detail=f"Insufficient permissions. Required: {', '.join(allowed)}",
            )
        return user
    return _check


def require_effective_role(*allowed_org_roles: OrgRole):
    """
    Dependency factory: enforce role based on active org membership role
    (or platform User.role if user has no org membership).
    Prevents VIEWER users from mutating resources while letting org SUPER_ADMIN/ADMIN/OPERATOR
    manage their own organization's resources.
    """
    from auth import get_current_user
    from models import UserRole

    async def _check(
        user: User = Depends(get_current_user),
        db: AsyncSession = Depends(get_db),
    ) -> User:
        org_role = await get_user_org_role(user, db)
        allowed = {r.value if hasattr(r, "value") else str(r) for r in allowed_org_roles}

        if org_role is not None:
            role_val = org_role.value if hasattr(org_role, "value") else str(org_role)
            if role_val in allowed:
                return user
            raise HTTPException(
                status_code=403,
                detail=f"Insufficient organization permissions. Required: {', '.join(sorted(allowed))}",
            )

        # Fallback if user is not in any org: map UserRole -> OrgRole equivalents
        user_role = user.role.value if hasattr(user.role, "value") else str(user.role)
        if user_role == UserRole.ADMIN.value and (OrgRole.ADMIN.value in allowed or OrgRole.SUPER_ADMIN.value in allowed):
            return user
        if user_role in allowed:
            return user
        raise HTTPException(
            status_code=403,
            detail=f"Insufficient permissions. Required: {', '.join(sorted(allowed))}",
        )

    return _check


require_operator_access = require_effective_role(OrgRole.SUPER_ADMIN, OrgRole.ADMIN, OrgRole.OPERATOR)
require_admin_access = require_effective_role(OrgRole.SUPER_ADMIN, OrgRole.ADMIN)
