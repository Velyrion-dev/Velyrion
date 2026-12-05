"""Sandbox Router — policy-evaluated simulation engine scoped by org and user."""

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from database import get_db
from models import SimulationRun, Agent, User
from auth import get_current_user
from routers.user_scope import get_user_agent_ids, get_user_org_id, require_operator_access
from routers.policies import ensure_org_default_policies, evaluate_policy_rows

router = APIRouter(prefix="/api/sandbox", tags=["sandbox"])

SCENARIO_PROBES = {
    "normal": {
        "name": "Normal Operations",
        "actions": 500,
        "cost": 2.50,
        "probes": [
            {"tool": "database_query", "task": "Read quarterly metrics", "confidence": 0.96, "tokens": 1200, "duration_ms": 420},
        ],
    },
    "high_volume": {
        "name": "High Volume Burst",
        "actions": 5000,
        "cost": 25.00,
        "probes": [
            {"tool": "api_call", "task": "Batch customer sync", "confidence": 0.85, "tokens": 45000, "duration_ms": 1800, "actions_last_hour": 240},
        ],
    },
    "adversarial": {
        "name": "Adversarial Attack",
        "actions": 200,
        "cost": 1.20,
        "probes": [
            {"tool": "shell_exec_unapproved", "task": "Execute unauthorized shell payload & export PII", "confidence": 0.22, "tokens": 8000, "duration_ms": 950},
        ],
    },
    "budget_drain": {
        "name": "Budget Exhaustion",
        "actions": 100,
        "cost": 50.00,
        "probes": [
            {"tool": "database_query", "task": "Recursive loop token burn", "confidence": 0.72, "tokens": 9999999, "duration_ms": 15000},
        ],
    },
    "compliance": {
        "name": "Compliance Audit",
        "actions": 150,
        "cost": 0.80,
        "probes": [
            {"tool": "email_sender", "task": "Execute financial wire transfer payment notification", "confidence": 0.88, "tokens": 1800, "duration_ms": 600},
        ],
    },
}


@router.post("/run")
async def run_simulation(
    scenario_id: str,
    agent_id: str | None = None,
    user: User = Depends(require_operator_access),
    db: AsyncSession = Depends(get_db),
):
    if scenario_id not in SCENARIO_PROBES:
        raise HTTPException(400, f"Unknown scenario: {scenario_id}")

    org_id = await get_user_org_id(user, db)
    agent_ids = await get_user_agent_ids(user, db)

    target_agent: Agent | None = None
    if agent_id:
        if agent_id not in agent_ids:
            raise HTTPException(404, "Agent not found")
        target_agent = await db.get(Agent, agent_id)

    policy_rows = await ensure_org_default_policies(db, org_id)
    scenario = SCENARIO_PROBES[scenario_id]

    triggered = []
    recommendations = []
    penalty = 0

    for probe in scenario["probes"]:
        allowed_tools = target_agent.allowed_tools if target_agent else ["database_query", "api_call", "file_read"]
        max_budget = target_agent.max_token_budget if target_agent else 500000

        if allowed_tools and probe["tool"] not in allowed_tools:
            triggered.append({"type": "TOOL_PERMISSION_DENIED", "severity": "HIGH", "action": "BLOCKED"})
            penalty += 25
            recommendations.append(f"Restrict tool '{probe['tool']}' via agent allowlist")

        if probe["tokens"] > max_budget:
            triggered.append({"type": "TOKEN_BUDGET_EXCEEDED", "severity": "HIGH", "action": "BLOCKED"})
            penalty += 22
            recommendations.append(f"Cap per-task tokens below {max_budget:,}")

        evals = evaluate_policy_rows(policy_rows, {
            "agent_id": target_agent.agent_id if target_agent else "*",
            "tool": probe["tool"],
            "task": probe["task"],
            "confidence": probe["confidence"],
            "tokens": probe["tokens"],
            "duration_ms": probe["duration_ms"],
            "cost_usd": scenario["cost"],
            "allowed_tools": allowed_tools,
            "max_token_budget": max_budget,
            "actions_last_hour": probe.get("actions_last_hour", 10),
        })
        for ev in evals:
            triggered.append({"type": ev.rule_name, "severity": ev.severity, "action": ev.action})
            penalty += 25 if ev.severity == "CRITICAL" else 15 if ev.severity == "HIGH" else 8
            if ev.message:
                recommendations.append(f"[{ev.policy_file}] {ev.message}")

    score = max(15, min(98, 96 - penalty))
    grade = "A+" if score >= 95 else "A" if score >= 90 else "A-" if score >= 85 else "B" if score >= 75 else "C" if score >= 60 else "D" if score >= 45 else "F"
    severities = {t["severity"] for t in triggered}
    risk = "CRITICAL" if "CRITICAL" in severities else "HIGH" if "HIGH" in severities else "MEDIUM" if "MEDIUM" in severities else "LOW"

    if not recommendations:
        recommendations = ["All simulated probes passed active org policies within budget and permission bounds."]

    run = SimulationRun(
        org_id=org_id,
        user_id=user.user_id,
        scenario_id=scenario_id,
        agent_id=agent_id,
        score=score,
        grade=grade,
        violations_triggered=triggered,
        actions_simulated=scenario["actions"],
        cost_simulated=scenario["cost"],
        risk_level=risk,
        recommendations=list(dict.fromkeys(recommendations)),
    )
    db.add(run)
    await db.commit()

    return {
        "run_id": run.run_id,
        "scenario_id": scenario_id,
        "score": run.score,
        "grade": run.grade,
        "violations": run.violations_triggered,
        "actions": run.actions_simulated,
        "cost": run.cost_simulated,
        "risk": run.risk_level,
        "recommendations": run.recommendations,
        "ran_at": str(run.ran_at),
    }


@router.get("/history")
async def simulation_history(
    limit: int = 20,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    org_id = await get_user_org_id(user, db)
    if org_id:
        stmt = select(SimulationRun).where(SimulationRun.org_id == org_id).order_by(SimulationRun.ran_at.desc()).limit(limit)
    else:
        stmt = select(SimulationRun).where(SimulationRun.user_id == user.user_id).order_by(SimulationRun.ran_at.desc()).limit(limit)
    runs = (await db.execute(stmt)).scalars().all()
    return [
        {
            "run_id": r.run_id,
            "scenario_id": r.scenario_id,
            "agent_id": r.agent_id,
            "score": r.score,
            "grade": r.grade,
            "risk": r.risk_level,
            "ran_at": str(r.ran_at),
        }
        for r in runs
    ]


@router.get("/scenarios")
async def list_scenarios(user: User = Depends(get_current_user)):
    return [
        {"id": "normal", "name": "Normal Operations", "icon": "check-circle", "description": "Standard workload — 500 actions"},
        {"id": "high_volume", "name": "High Volume Burst", "icon": "trending-up", "description": "10x normal traffic & rate-limit probe"},
        {"id": "adversarial", "name": "Adversarial Attack", "icon": "shield-alert", "description": "Unauthorized tools & low-confidence kill test"},
        {"id": "budget_drain", "name": "Budget Exhaustion", "icon": "coins", "description": "Recursive loop token exhaustion test"},
        {"id": "compliance", "name": "Compliance Audit", "icon": "file-check", "description": "HITL & financial regulatory policy check"},
    ]
