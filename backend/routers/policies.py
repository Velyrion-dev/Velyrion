"""Policy Engine Router — DB-persisted, org-scoped governance policies with YAML template defaults."""

import importlib.util
import re
import yaml
from pathlib import Path
from fastapi import APIRouter, HTTPException, Depends
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from database import get_db
from auth import get_current_user
from models import User, GovernancePolicy
from routers.user_scope import (
    get_user_org_id,
    require_admin_access,
    require_operator_access,
)

router = APIRouter(prefix="/api/policies", tags=["policies"])

_CANDIDATE_DIRS = [
    Path(__file__).parent.parent.parent / "policies",
    Path(__file__).parent.parent / "policies",
]
POLICY_DIR = next((d for d in _CANDIDATE_DIRS if d.exists()), _CANDIDATE_DIRS[0])

_BUILTIN_DEFAULT_POLICIES = [
    {
        "filename": "finance-agents.yaml",
        "name": "Finance Agent Guardrails",
        "version": "1.0",
        "agents": ["*"],
        "rules": [
            {"name": "Block unauthorized tools", "condition": "tool_used NOT IN agent.allowed_tools", "action": "BLOCK", "severity": "HIGH", "message": "Agent attempted to use a tool outside its permission set"},
            {"name": "Require approval for financial transactions", "condition": "task contains 'transaction' OR task contains 'wire transfer' OR task contains 'payment' OR task contains 'refund' OR tool_used == 'issue_refund'", "action": "REQUIRE_APPROVAL", "severity": "MEDIUM", "message": "Financial transactions and refunds require human approval"},
            {"name": "Token budget enforcement", "condition": "token_cost > max_token_budget", "action": "BLOCK", "severity": "MEDIUM", "message": "Agent exceeded its allocated token budget"},
            {"name": "Kill switch — very low confidence", "condition": "confidence_score < 0.3", "action": "KILL", "severity": "CRITICAL", "message": "Agent confidence critically low — terminated for safety"},
            {"name": "Rate limit — max 100 actions per hour", "condition": "actions_last_hour > 100", "action": "THROTTLE", "severity": "LOW", "message": "Agent action rate exceeds hourly limit"},
        ],
    },
    {
        "filename": "soc2-compliance.yaml",
        "name": "SOC2 Type II Baseline",
        "version": "1.0",
        "agents": ["*"],
        "rules": [
            {"name": "Block sensitive data export", "condition": "task contains 'export' AND task contains 'ssn'", "action": "BLOCK", "severity": "CRITICAL", "message": "Bulk PII/SSN export blocked under SOC2 CC6.1"},
            {"name": "Require HITL on destructive database operations", "condition": "task contains 'drop table' OR task contains 'truncate'", "action": "REQUIRE_APPROVAL", "severity": "CRITICAL", "message": "Destructive schema operation requires human approval"},
        ],
    },
]


def _validate_filename(filename: str) -> str:
    """Validate policy identifier to prevent path traversal."""
    if not filename or ".." in filename or "/" in filename or "\\" in filename:
        raise HTTPException(400, "Invalid policy filename")
    if not re.match(r"^[a-zA-Z0-9_\-]+\.yaml$", filename):
        raise HTTPException(400, "Filename must be alphanumeric with .yaml extension")
    return filename


def _slugify_filename(name: str) -> str:
    slug = re.sub(r"[^a-zA-Z0-9_\-]+", "-", name.strip().lower()).strip("-")
    if not slug:
        raise HTTPException(400, "Invalid policy name")
    return f"{slug}.yaml"


class PolicyRule(BaseModel):
    name: str
    condition: str
    action: str  # BLOCK, WARN, REQUIRE_APPROVAL, KILL, THROTTLE
    severity: str = "MEDIUM"
    message: str = ""


class PolicySchema(BaseModel):
    name: str
    version: str = "1.0"
    agents: list[str] = ["*"]
    rules: list[PolicyRule]


class PolicyResponse(BaseModel):
    filename: str
    name: str
    version: str
    agents: list[str]
    rules_count: int


async def ensure_org_default_policies(db: AsyncSession, org_id: str | None) -> list[GovernancePolicy]:
    """Ensure the org has persisted DB policies; seed from YAML templates on first access."""
    if org_id:
        stmt = select(GovernancePolicy).where(GovernancePolicy.org_id == org_id)
    else:
        stmt = select(GovernancePolicy).where(GovernancePolicy.org_id.is_(None))
    existing = (await db.execute(stmt)).scalars().all()
    if existing:
        return list(existing)

    seeded: list[GovernancePolicy] = []
    if POLICY_DIR.exists():
        for f in sorted(POLICY_DIR.glob("*.yaml")):
            try:
                with open(f, encoding="utf-8") as fh:
                    data = yaml.safe_load(fh)
                p = data.get("policy", data)
                row = GovernancePolicy(
                    org_id=org_id,
                    filename=f.name,
                    name=p.get("name", f.stem),
                    version=str(p.get("version", "1.0")),
                    agents=p.get("agents", ["*"]),
                    rules=p.get("rules", []),
                    enabled=True,
                )
                db.add(row)
                seeded.append(row)
            except Exception:
                pass
        if seeded:
            await db.commit()
            return seeded

    for tpl in _BUILTIN_DEFAULT_POLICIES:
        row = GovernancePolicy(
            org_id=org_id,
            filename=tpl["filename"],
            name=tpl["name"],
            version=tpl["version"],
            agents=tpl["agents"],
            rules=tpl["rules"],
            enabled=True,
        )
        db.add(row)
        seeded.append(row)
    if seeded:
        await db.commit()
    return seeded


# ── List all policies ────────────────────────────────────────────────────

@router.get("", response_model=list[PolicyResponse])
async def list_policies(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """List all governance policies for the user's organization."""
    org_id = await get_user_org_id(user, db)
    rows = await ensure_org_default_policies(db, org_id)
    return [
        PolicyResponse(
            filename=r.filename,
            name=r.name,
            version=r.version,
            agents=list(r.agents or ["*"]),
            rules_count=len(r.rules or []),
        )
        for r in rows
    ]


# ── Get a specific policy ────────────────────────────────────────────────

@router.get("/{filename}")
async def get_policy(
    filename: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Get full policy content by filename within the user's organization."""
    filename = _validate_filename(filename)
    org_id = await get_user_org_id(user, db)
    await ensure_org_default_policies(db, org_id)

    stmt = select(GovernancePolicy).where(GovernancePolicy.filename == filename)
    if org_id:
        stmt = stmt.where(GovernancePolicy.org_id == org_id)
    else:
        stmt = stmt.where(GovernancePolicy.org_id.is_(None))
    row = (await db.execute(stmt)).scalars().first()
    if not row:
        raise HTTPException(404, f"Policy '{filename}' not found")

    return {
        "policy": {
            "name": row.name,
            "version": row.version,
            "agents": list(row.agents or ["*"]),
            "rules": list(row.rules or []),
        }
    }


# ── Create/update a policy ───────────────────────────────────────────────

@router.post("", status_code=201)
async def create_policy(
    policy: PolicySchema,
    user: User = Depends(require_admin_access),
    db: AsyncSession = Depends(get_db),
):
    """Create or update an org-scoped governance policy (Admin only)."""
    org_id = await get_user_org_id(user, db)
    filename = _validate_filename(_slugify_filename(policy.name))

    stmt = select(GovernancePolicy).where(GovernancePolicy.filename == filename)
    if org_id:
        stmt = stmt.where(GovernancePolicy.org_id == org_id)
    else:
        stmt = stmt.where(GovernancePolicy.org_id.is_(None))
    existing = (await db.execute(stmt)).scalars().first()

    rules_payload = [r.model_dump() for r in policy.rules]
    if existing:
        existing.name = policy.name
        existing.version = policy.version
        existing.agents = policy.agents
        existing.rules = rules_payload
        existing.enabled = True
    else:
        db.add(GovernancePolicy(
            org_id=org_id,
            created_by=user.user_id,
            filename=filename,
            name=policy.name,
            version=policy.version,
            agents=policy.agents,
            rules=rules_payload,
            enabled=True,
        ))

    await db.commit()
    return {"filename": filename, "message": f"Policy '{policy.name}' saved"}


# ── Delete a policy ─────────────────────────────────────────────────────

@router.delete("/{filename}")
async def delete_policy(
    filename: str,
    user: User = Depends(require_admin_access),
    db: AsyncSession = Depends(get_db),
):
    """Delete an org-scoped policy (Admin only)."""
    filename = _validate_filename(filename)
    org_id = await get_user_org_id(user, db)

    stmt = select(GovernancePolicy).where(GovernancePolicy.filename == filename)
    if org_id:
        stmt = stmt.where(GovernancePolicy.org_id == org_id)
    else:
        stmt = stmt.where(GovernancePolicy.org_id.is_(None))
    row = (await db.execute(stmt)).scalars().first()
    if not row:
        raise HTTPException(404, f"Policy '{filename}' not found")

    await db.delete(row)
    await db.commit()
    return {"message": f"Policy '{filename}' deleted"}


# ── Evaluate policies against an action ──────────────────────────────────

class EvalRequest(BaseModel):
    agent_id: str
    tool_used: str = ""
    task: str = ""
    confidence_score: float = 1.0
    token_cost: int = 0
    duration_ms: int = 0
    cost_usd: float = 0.0
    allowed_tools: list[str] = []
    max_token_budget: int = 999999


class EvalViolation(BaseModel):
    rule_name: str
    action: str
    severity: str
    message: str
    policy_file: str


_CACHED_POLICY_CLS = None


def _load_policy_class():
    """Load sdk/velyrion/policy.py directly without executing sdk/velyrion/__init__.py (avoids requests dep)."""
    global _CACHED_POLICY_CLS
    if _CACHED_POLICY_CLS is not None:
        return _CACHED_POLICY_CLS

    candidate_paths = [
        Path(__file__).parent.parent.parent / "sdk" / "velyrion" / "policy.py",
        Path(__file__).parent.parent / "sdk" / "velyrion" / "policy.py",
    ]
    for policy_file in candidate_paths:
        if policy_file.exists():
            spec = importlib.util.spec_from_file_location("velyrion_policy_standalone", policy_file)
            if spec and spec.loader:
                mod = importlib.util.module_from_spec(spec)
                spec.loader.exec_module(mod)
                _CACHED_POLICY_CLS = mod.Policy
                return _CACHED_POLICY_CLS

    from velyrion.policy import Policy  # Fallback if velyrion package is pip-installed
    _CACHED_POLICY_CLS = Policy
    return _CACHED_POLICY_CLS


def evaluate_policy_rows(rows: list[GovernancePolicy], req_kwargs: dict) -> list[EvalViolation]:
    """Evaluate a list of DB GovernancePolicy rows using the SDK Policy evaluator."""
    Policy = _load_policy_class()

    all_violations: list[EvalViolation] = []
    for row in rows:
        if not row.enabled:
            continue
        try:
            policy = Policy.from_dict({
                "policy": {
                    "name": row.name,
                    "version": row.version,
                    "agents": list(row.agents or ["*"]),
                    "rules": list(row.rules or []),
                }
            })
            violations = policy.evaluate(**req_kwargs)
            for v in violations:
                all_violations.append(EvalViolation(
                    rule_name=v.rule_name,
                    action=v.action,
                    severity=v.severity,
                    message=v.message,
                    policy_file=row.filename,
                ))
        except Exception:
            pass
    return all_violations


@router.post("/evaluate", response_model=list[EvalViolation])
async def evaluate_policies(
    req: EvalRequest,
    user: User = Depends(require_operator_access),
    db: AsyncSession = Depends(get_db),
):
    """Evaluate all active org policies against a proposed action."""
    org_id = await get_user_org_id(user, db)
    rows = await ensure_org_default_policies(db, org_id)

    try:
        return evaluate_policy_rows(rows, {
            "agent_id": req.agent_id,
            "tool": req.tool_used,
            "task": req.task,
            "confidence": req.confidence_score,
            "tokens": req.token_cost,
            "duration_ms": req.duration_ms,
            "cost_usd": req.cost_usd,
            "allowed_tools": req.allowed_tools,
            "max_token_budget": req.max_token_budget,
        })
    except ImportError:
        raise HTTPException(500, "SDK policy module not available")
