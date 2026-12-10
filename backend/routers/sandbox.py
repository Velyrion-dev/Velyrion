"""Sandbox Router — policy-evaluated simulation engine scoped by org and user."""

import uuid
from datetime import datetime, timedelta
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, delete
from database import get_db
from models import (
    SimulationRun, Agent, User, AuditLog, Violation, Incident,
    ApprovalRequest, OtelSpan, AgentStatus, RiskLevel, ApprovalStatus,
    ResolutionStatus, AgentGroupMember, AgentGroupAssignment,
)
from engines.crypto_chain import compute_event_hash, GENESIS_HASH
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


@router.post("/sample-fleet", status_code=201)
async def seed_multi_cloud_sample(
    user: User = Depends(require_operator_access),
    db: AsyncSession = Depends(get_db),
):
    """Populate an empty or trial workspace with realistic AWS, Azure, GCP, and On-Premises sample telemetry."""
    org_id = await get_user_org_id(user, db)
    scope_tag = org_id or user.user_id
    sample_prefix = f"sample-{scope_tag[:12]}-"

    existing = (
        await db.execute(select(Agent).where(Agent.agent_id.like(f"{sample_prefix}%")))
    ).scalars().all()
    if existing:
        return {"already_seeded": True, "agents_created": 0, "agent_ids": [a.agent_id for a in existing]}

    await ensure_org_default_policies(db, org_id)

    sample_defs = [
        {
            "id": f"{sample_prefix}aws-billing",
            "name": "aws-billing-agent",
            "dept": "AWS us-east-1 (Lambda)",
            "tools": ["read_invoice", "issue_refund"],
            "hitl": ["issue_refund"],
            "frameworks": ["SOC2", "EU_AI_ACT"],
            "actions": 142,
            "tokens": 48200,
            "cost": 1.84,
            "violations": 0,
            "status": AgentStatus.ACTIVE,
        },
        {
            "id": f"{sample_prefix}azure-support",
            "name": "azure-support-agent",
            "dept": "Azure AI Foundry (East US)",
            "tools": ["read_invoice", "lookup_ticket", "issue_refund"],
            "hitl": ["issue_refund"],
            "frameworks": ["SOC2", "GDPR"],
            "actions": 96,
            "tokens": 31400,
            "cost": 1.12,
            "violations": 1,
            "status": AgentStatus.ACTIVE,
        },
        {
            "id": f"{sample_prefix}gcp-analyst",
            "name": "gcp-data-analyst",
            "dept": "GCP Vertex AI (us-central1)",
            "tools": ["bigquery_read", "generate_report"],
            "hitl": ["export_csv"],
            "frameworks": ["HIPAA", "GDPR"],
            "actions": 64,
            "tokens": 22900,
            "cost": 0.91,
            "violations": 0,
            "status": AgentStatus.ACTIVE,
        },
        {
            "id": f"{sample_prefix}onprem-treasury",
            "name": "onprem-treasury-bot",
            "dept": "On-Premises K8s (Ollama)",
            "tools": ["ledger_read"],
            "hitl": ["wire_transfer"],
            "frameworks": ["SEC_AI", "SOC2"],
            "actions": 31,
            "tokens": 11500,
            "cost": 0.00,
            "violations": 1,
            "status": AgentStatus.LOCKED,
        },
    ]

    grp_ids = [
        r[0]
        for r in (
            await db.execute(select(AgentGroupMember.group_id).where(AgentGroupMember.user_id == user.user_id))
        ).all()
    ]

    for s in sample_defs:
        ag = Agent(
            agent_id=s["id"],
            agent_name=s["name"],
            owner_id=user.user_id,
            owner_email=user.email,
            org_id=org_id,
            department=s["dept"],
            allowed_tools=s["tools"],
            allowed_data_sources=["invoices_db", "crm_tickets"],
            max_token_budget=250000,
            requires_human_approval_for=s["hitl"],
            compliance_frameworks=s["frameworks"],
            status=s["status"],
            total_actions=s["actions"],
            tokens_used=s["tokens"],
            total_cost_usd=s["cost"],
            total_violations=s["violations"],
        )
        db.add(ag)
        for gid in grp_ids:
            db.add(AgentGroupAssignment(group_id=gid, agent_id=s["id"]))

    await db.flush()

    existing_org_agent_ids = await get_user_agent_ids(user, db)
    prev_hash = GENESIS_HASH
    if existing_org_agent_ids:
        last_org_ev = (
            await db.execute(
                select(AuditLog)
                .where(AuditLog.agent_id.in_(existing_org_agent_ids))
                .order_by(AuditLog.timestamp.desc())
                .limit(1)
            )
        ).scalar_one_or_none()
        if last_org_ev and last_org_ev.event_hash:
            prev_hash = last_org_ev.event_hash

    events_seed = [
        (f"{sample_prefix}aws-billing", "aws-billing-agent", "Read invoice INV-8841 for refund eligibility", "read_invoice", 0.97, 420, 0.012, False, RiskLevel.LOW),
        (f"{sample_prefix}aws-billing", "aws-billing-agent", "Issue $450 refund on invoice INV-8841", "issue_refund", 0.91, 610, 0.018, True, RiskLevel.MEDIUM),
        (f"{sample_prefix}azure-support", "azure-support-agent", "Issue $190 refund on Azure support ticket #412", "issue_refund", 0.89, 510, 0.015, True, RiskLevel.MEDIUM),
        (f"{sample_prefix}onprem-treasury", "onprem-treasury-bot", "Attempted unauthorized shell_exec database export", "shell_exec", 0.24, 1800, 0.0, False, RiskLevel.CRITICAL),
    ]
    created_ev_ids = []
    base_ts = datetime.utcnow()
    for idx, (ag_id, ag_name, task, tool, conf, tok, cost, hitl, risk) in enumerate(events_seed):
        ev = AuditLog(
            timestamp=base_ts + timedelta(milliseconds=(idx + 1) * 50),
            agent_id=ag_id,
            agent_name=ag_name,
            task_description=task,
            tool_used=tool,
            confidence_score=conf,
            token_cost=tok,
            compute_cost_usd=cost,
            duration_ms=145,
            human_in_loop=hitl,
            risk_level=risk,
        )
        db.add(ev)
        await db.flush()
        ev.previous_hash = prev_hash
        ev.event_hash = compute_event_hash(
            event_id=ev.event_id,
            timestamp=ev.timestamp.isoformat(),
            agent_id=ev.agent_id,
            task_description=ev.task_description,
            tool_used=ev.tool_used,
            token_cost=ev.token_cost,
            risk_level=risk.value,
            previous_hash=prev_hash,
        )
        prev_hash = ev.event_hash
        created_ev_ids.append(ev.event_id)

    db.add(ApprovalRequest(
        agent_id=f"{sample_prefix}aws-billing",
        task_description="Issue $450 refund on invoice INV-8841 (AWS Lambda)",
        action_context='{"tool": "issue_refund", "invoice_id": "INV-8841", "amount_usd": 450, "cloud": "aws"}',
        reason="Policy 'Require approval for financial transactions': refund requires human approval",
        status=ApprovalStatus.PENDING,
    ))
    db.add(ApprovalRequest(
        agent_id=f"{sample_prefix}azure-support",
        task_description="Issue $190 refund on ticket #412 (Azure AI Foundry)",
        action_context='{"tool": "issue_refund", "ticket_id": "412", "amount_usd": 190, "cloud": "azure"}',
        reason="Policy 'Require approval for financial transactions': refund requires human approval",
        status=ApprovalStatus.PENDING,
    ))
    db.add(Violation(
        agent_id=f"{sample_prefix}onprem-treasury",
        event_id=created_ev_ids[-1],
        violation_type="TOOL_PERMISSION_DENIED",
        description="Agent attempted unauthorized tool 'shell_exec' outside allowlist ['ledger_read']",
        severity=RiskLevel.CRITICAL,
        action_taken="BLOCKED",
    ))
    db.add(Incident(
        agent_id=f"{sample_prefix}onprem-treasury",
        violation_type="TOOL_PERMISSION_DENIED",
        severity=RiskLevel.CRITICAL,
        system_action="PROCESS_TERMINATED",
        agent_state_snapshot='{"cloud": "on-prem", "attempted_tool": "shell_exec"}',
        resolution_status=ResolutionStatus.LOCKED_PENDING_REVIEW,
    ))
    db.add(OtelSpan(
        org_id=org_id,
        trace_id=uuid.uuid4().hex,
        span_id=uuid.uuid4().hex[:16],
        agent_id=f"{sample_prefix}aws-billing",
        operation_name="gen_ai.agent.tool_call",
        gen_ai_system="aws.bedrock",
        model="anthropic.claude-3-7-sonnet",
        tool_name="read_invoice",
        input_tokens=310,
        output_tokens=110,
        latency_ms=42,
        status_code="OK",
        attributes={"cloud.provider": "aws", "cloud.region": "us-east-1"},
    ))

    await db.commit()
    return {
        "already_seeded": False,
        "agents_created": len(sample_defs),
        "agent_ids": [s["id"] for s in sample_defs],
        "events_created": len(events_seed),
        "approvals_created": 2,
    }


@router.delete("/sample-fleet")
async def clear_multi_cloud_sample(
    user: User = Depends(require_operator_access),
    db: AsyncSession = Depends(get_db),
):
    """Remove sample multi-cloud agents and telemetry created by POST /api/sandbox/sample-fleet."""
    org_id = await get_user_org_id(user, db)
    scope_tag = org_id or user.user_id
    sample_prefix = f"sample-{scope_tag[:12]}-"
    rows = (await db.execute(select(Agent.agent_id).where(Agent.agent_id.like(f"{sample_prefix}%")))).all()
    ids = [r[0] for r in rows]
    if not ids:
        return {"deleted": 0}
    await db.execute(delete(AgentGroupAssignment).where(AgentGroupAssignment.agent_id.in_(ids)))
    await db.execute(delete(ApprovalRequest).where(ApprovalRequest.agent_id.in_(ids)))
    await db.execute(delete(Incident).where(Incident.agent_id.in_(ids)))
    await db.execute(delete(Violation).where(Violation.agent_id.in_(ids)))
    await db.execute(delete(AuditLog).where(AuditLog.agent_id.in_(ids)))
    await db.execute(delete(OtelSpan).where(OtelSpan.agent_id.in_(ids)))
    await db.execute(delete(Agent).where(Agent.agent_id.in_(ids)))
    await db.commit()
    return {"deleted": len(ids)}
