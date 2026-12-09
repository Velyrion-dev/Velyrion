"""Regulatory Autopilot Router — compliance assessment against real data."""

from datetime import datetime, timezone
from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func, delete
from database import get_db
from models import (
    Agent,
    AuditLog,
    Violation,
    Anomaly,
    Incident,
    ApprovalRequest,
    GovernancePolicy,
    WebhookEndpoint,
    RegulatoryAssessment,
    User,
)
from auth import get_current_user
from routers.user_scope import get_user_org_id, get_user_agent_ids, require_operator_access

router = APIRouter(prefix="/api/regulatory", tags=["regulatory"])

SCORING_DEFINITION = (
    "Percentage of controls with demonstrated operational evidence "
    "(compliant = 1, partial / needs_evidence / non_compliant = 0). "
    "Configured capabilities without fleet telemetry are marked 'Needs Evidence' or 'Partial'."
)


async def _gather_evidence_summary(
    db: AsyncSession,
    org_id: str | None = None,
    agent_ids: list[str] | None = None,
) -> dict[str, int]:
    """Collect org/agent-scoped telemetry counts for compliance traceability."""
    if agent_ids is not None:
        if agent_ids:
            agent_count = (await db.execute(select(func.count()).select_from(Agent).where(Agent.agent_id.in_(agent_ids)))).scalar() or 0
            event_count = (await db.execute(select(func.count()).select_from(AuditLog).where(AuditLog.agent_id.in_(agent_ids)))).scalar() or 0
            violation_count = (await db.execute(select(func.count()).select_from(Violation).where(Violation.agent_id.in_(agent_ids)))).scalar() or 0
            anomaly_count = (await db.execute(select(func.count()).select_from(Anomaly).where(Anomaly.agent_id.in_(agent_ids)))).scalar() or 0
            incident_count = (await db.execute(select(func.count()).select_from(Incident).where(Incident.agent_id.in_(agent_ids)))).scalar() or 0
            approval_count = (await db.execute(select(func.count()).select_from(ApprovalRequest).where(ApprovalRequest.agent_id.in_(agent_ids)))).scalar() or 0
        else:
            agent_count = event_count = violation_count = anomaly_count = incident_count = approval_count = 0
    else:
        agent_count = (await db.execute(select(func.count()).select_from(Agent))).scalar() or 0
        event_count = (await db.execute(select(func.count()).select_from(AuditLog))).scalar() or 0
        violation_count = (await db.execute(select(func.count()).select_from(Violation))).scalar() or 0
        anomaly_count = (await db.execute(select(func.count()).select_from(Anomaly))).scalar() or 0
        incident_count = (await db.execute(select(func.count()).select_from(Incident))).scalar() or 0
        approval_count = (await db.execute(select(func.count()).select_from(ApprovalRequest))).scalar() or 0

    if org_id:
        policy_count = (await db.execute(select(func.count()).select_from(GovernancePolicy).where(GovernancePolicy.org_id == org_id, GovernancePolicy.enabled == True))).scalar() or 0
        webhook_count = (await db.execute(select(func.count()).select_from(WebhookEndpoint).where(WebhookEndpoint.org_id == org_id, WebhookEndpoint.enabled == True))).scalar() or 0
    else:
        policy_count = (await db.execute(select(func.count()).select_from(GovernancePolicy).where(GovernancePolicy.org_id.is_(None), GovernancePolicy.enabled == True))).scalar() or 0
        webhook_count = (await db.execute(select(func.count()).select_from(WebhookEndpoint).where(WebhookEndpoint.org_id.is_(None), WebhookEndpoint.enabled == True))).scalar() or 0

    return {
        "agents": agent_count,
        "events": event_count,
        "violations": violation_count,
        "anomalies": anomaly_count,
        "incidents": incident_count,
        "approvals": approval_count,
        "policies": policy_count,
        "webhooks": webhook_count,
    }


async def assess_compliance(
    db: AsyncSession,
    org_id: str | None = None,
    agent_ids: list[str] | None = None,
    evidence: dict[str, int] | None = None,
):
    """Run compliance assessment against all regulations using org-scoped platform telemetry."""
    if evidence is None:
        evidence = await _gather_evidence_summary(db, org_id=org_id, agent_ids=agent_ids)

    agent_count = evidence["agents"]
    event_count = evidence["events"]
    violation_count = evidence["violations"]
    anomaly_count = evidence["anomalies"]
    incident_count = evidence["incidents"]
    approval_count = evidence["approvals"]
    policy_count = evidence["policies"]
    webhook_count = evidence["webhooks"]

    has_agents = agent_count > 0
    has_audit = event_count > 0
    has_policies = policy_count > 0
    has_webhooks = webhook_count > 0

    def _telemetry_status(observed_count: int) -> str:
        if not has_agents and not has_audit:
            return "needs_evidence"
        if observed_count > 0:
            return "compliant"
        return "partial"

    regulations = [
        {
            "regulation_id": "eu_ai_act", "regulation_name": "EU AI Act 2025",
            "requirements": [
                {
                    "name": "Risk Classification System",
                    "status": "compliant" if has_agents else "needs_evidence",
                    "detail": (
                        f"{agent_count} registered agent(s) classified by risk tier."
                        if has_agents else "Needs evidence: register at least 1 agent to assign risk classifications."
                    ),
                },
                {
                    "name": "Human Oversight Mechanism",
                    "status": "compliant" if approval_count > 0 else ("partial" if has_audit else "needs_evidence"),
                    "detail": (
                        f"HITL approval gateway active; {approval_count} approval review(s) recorded."
                        if approval_count > 0
                        else "Configured capability: HITL approval rules active, 0 approval requests exercised in this scope."
                    ),
                },
                {
                    "name": "Transparency & Audit Trail",
                    "status": "compliant" if has_audit else "needs_evidence",
                    "detail": (
                        f"{event_count} event(s) logged in hash-chained audit ledger."
                        if has_audit else "Needs evidence: 0 governed events recorded yet."
                    ),
                },
                {
                    "name": "Technical Documentation",
                    "status": "compliant" if (has_agents and has_policies) else ("partial" if has_agents else "needs_evidence"),
                    "detail": (
                        f"{agent_count} agent record(s) and {policy_count} active policy file(s) documented."
                        if has_agents else "Needs evidence: no registered agents or org policies documented yet."
                    ),
                },
                {
                    "name": "Anomaly Monitoring",
                    "status": "compliant" if has_audit else "needs_evidence",
                    "detail": (
                        f"Heuristic/baseline drift checks active across {event_count} events ({anomaly_count} anomalies flagged)."
                        if has_audit else "Configured capability: anomaly detector idle with 0 ingested events."
                    ),
                },
                {
                    "name": "Incident Response Plan",
                    "status": _telemetry_status(incident_count + violation_count),
                    "detail": (
                        f"{incident_count} incident(s) and {violation_count} violation(s) processed via containment workflow."
                        if (incident_count + violation_count) > 0
                        else "Configured capability: kill switch & incident escalation ready, 0 incidents/violations exercised yet."
                    ),
                },
            ],
        },
        {
            "regulation_id": "soc2", "regulation_name": "SOC 2 Type II",
            "requirements": [
                {
                    "name": "Access Controls",
                    "status": "compliant" if (has_agents and has_audit) else ("partial" if has_policies else "needs_evidence"),
                    "detail": (
                        f"Org-scoped RBAC and permission checks verified across {event_count} agent action(s)."
                        if (has_agents and has_audit)
                        else "Configured capability: RBAC and policy rules loaded, awaiting live agent traffic."
                    ),
                },
                {
                    "name": "Change Management",
                    "status": "compliant" if has_audit else "needs_evidence",
                    "detail": (
                        f"{event_count} action(s) recorded with cryptographic chain linkage."
                        if has_audit else "Needs evidence: no governed change or action telemetry recorded yet."
                    ),
                },
                {
                    "name": "Incident Management",
                    "status": _telemetry_status(incident_count + violation_count),
                    "detail": (
                        f"{incident_count} incident(s) tracked in containment ledger."
                        if (incident_count + violation_count) > 0
                        else "Configured capability: incident escalation ledger active, 0 incidents exercised yet."
                    ),
                },
                {
                    "name": "Monitoring & Alerting",
                    "status": "compliant" if (has_audit and has_webhooks) else ("partial" if (has_audit or has_webhooks) else "needs_evidence"),
                    "detail": (
                        f"Live WebSocket stream + {webhook_count} outbound alert destination(s) active."
                        if (has_audit and has_webhooks)
                        else f"{webhook_count} outbound webhook(s) configured; {event_count} event(s) monitored."
                    ),
                },
                {
                    "name": "Data Retention",
                    "status": "partial" if has_audit else "needs_evidence",
                    "detail": "Audit metadata retained; configure explicit retention & trace opt-in schedule per org.",
                },
                {
                    "name": "Vendor Management",
                    "status": "partial" if has_agents else "needs_evidence",
                    "detail": "Agent registry tracks deployed providers/tools; periodic vendor review remains manual.",
                },
            ],
        },
        {
            "regulation_id": "hipaa", "regulation_name": "HIPAA",
            "requirements": [
                {
                    "name": "Access Audit Trail",
                    "status": "compliant" if has_audit else "needs_evidence",
                    "detail": (
                        f"Every action logged across {event_count} telemetry event(s)."
                        if has_audit else "Needs evidence: 0 audit trail records in workspace."
                    ),
                },
                {
                    "name": "Minimum Necessary Rule",
                    "status": "compliant" if has_agents else "needs_evidence",
                    "detail": (
                        f"Tool and data-access allowlists scoped across {agent_count} agent(s)."
                        if has_agents else "Needs evidence: register agents with least-privilege tool allowlists."
                    ),
                },
                {
                    "name": "Breach Notification",
                    "status": "compliant" if (has_webhooks and has_audit) else ("partial" if has_webhooks else "needs_evidence"),
                    "detail": (
                        f"Automated alerts routed to {webhook_count} webhook destination(s)."
                        if has_webhooks else "Needs evidence: configure Slack/PagerDuty/webhook alert destination."
                    ),
                },
                {
                    "name": "Risk Assessment",
                    "status": "compliant" if has_agents else "needs_evidence",
                    "detail": (
                        f"Continuous Governance Score evaluated across {agent_count} agent(s)."
                        if has_agents else "Needs evidence: register agents to compute dimensional risk scores."
                    ),
                },
                {
                    "name": "Encryption",
                    "status": "partial",
                    "detail": "TLS in transit & hashed ledger digests active; customer-managed keys optional.",
                },
            ],
        },
        {
            "regulation_id": "gdpr", "regulation_name": "GDPR",
            "requirements": [
                {
                    "name": "Data Processing Records",
                    "status": "compliant" if has_audit else "needs_evidence",
                    "detail": (
                        f"{event_count} automated decision record(s) captured."
                        if has_audit else "Needs evidence: no AI processing records captured yet."
                    ),
                },
                {
                    "name": "Right to Explanation",
                    "status": "compliant" if has_audit else "needs_evidence",
                    "detail": (
                        "Replay and violation rationale captured per evaluated event."
                        if has_audit else "Needs evidence: replay/explanation trail awaits first ingested event."
                    ),
                },
                {
                    "name": "Data Minimization",
                    "status": "compliant" if has_agents else "needs_evidence",
                    "detail": (
                        "Agents constrained to declared tools/data sources; payload hashing active by default."
                        if has_agents else "Needs evidence: register agent tool/data scopes."
                    ),
                },
                {
                    "name": "Breach Detection",
                    "status": "compliant" if has_audit else "needs_evidence",
                    "detail": (
                        f"Anomaly engine evaluated {event_count} event(s) ({anomaly_count} flagged)."
                        if has_audit else "Configured capability: anomaly detection awaits live telemetry."
                    ),
                },
                {
                    "name": "DPO Support",
                    "status": "partial" if has_audit else "needs_evidence",
                    "detail": "JSON compliance pack exportable; DPO sign-off workflow manual.",
                },
            ],
        },
        {
            "regulation_id": "sec_ai", "regulation_name": "SEC AI Oversight",
            "requirements": [
                {
                    "name": "Algorithmic Accountability",
                    "status": "compliant" if has_audit else "needs_evidence",
                    "detail": (
                        f"Confidence, token cost, and outcome audited across {event_count} event(s)."
                        if has_audit else "Needs evidence: 0 governed actions logged yet."
                    ),
                },
                {
                    "name": "Risk Controls",
                    "status": "compliant" if (has_agents and has_policies) else ("partial" if has_agents else "needs_evidence"),
                    "detail": (
                        f"Budget caps and {policy_count} active runtime policy set(s) enforced."
                        if (has_agents and has_policies) else "Needs evidence: register agents with token budget limits."
                    ),
                },
                {
                    "name": "Market Manipulation Safeguards",
                    "status": _telemetry_status(anomaly_count + event_count),
                    "detail": (
                        f"Anomaly monitoring active across {event_count} action(s)."
                        if has_audit else "Configured capability: behavioral drift rules await telemetry."
                    ),
                },
                {
                    "name": "Regulatory Reporting",
                    "status": "compliant" if has_audit else "partial",
                    "detail": "Structured audit & compliance exports enabled; fleet telemetry strengthens evidence.",
                },
                {
                    "name": "Model Governance",
                    "status": "partial" if has_agents else "needs_evidence",
                    "detail": "Agent registry tracks ownership and tools; model card metadata optional.",
                },
            ],
        },
    ]

    if org_id:
        await db.execute(delete(RegulatoryAssessment).where(RegulatoryAssessment.org_id == org_id))
    else:
        await db.execute(delete(RegulatoryAssessment).where(RegulatoryAssessment.org_id.is_(None)))

    results = []
    for reg in regulations:
        compliant = sum(1 for r in reg["requirements"] if r["status"] == "compliant")
        rate = round((compliant / len(reg["requirements"])) * 100)
        assessment = RegulatoryAssessment(
            org_id=org_id,
            regulation_id=reg["regulation_id"],
            regulation_name=reg["regulation_name"],
            compliance_rate=rate,
            requirements=reg["requirements"],
        )
        db.add(assessment)
        results.append(assessment)

    await db.commit()
    return results


def _serialize_assessment(
    a: RegulatoryAssessment,
    tenant_scope: str,
    evidence: dict[str, int],
) -> dict:
    return {
        "assessment_id": a.assessment_id,
        "regulation_id": a.regulation_id,
        "regulation_name": a.regulation_name,
        "compliance_rate": a.compliance_rate,
        "requirements": a.requirements,
        "assessed_at": str(a.assessed_at),
        "tenant_scope": tenant_scope,
        "evidence_count": evidence["agents"] + evidence["events"],
        "evidence_summary": evidence,
        "scoring_definition": SCORING_DEFINITION,
    }


@router.get("")
async def list_assessments(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    org_id = await get_user_org_id(user, db)
    agent_ids = await get_user_agent_ids(user, db)
    evidence = await _gather_evidence_summary(db, org_id=org_id, agent_ids=agent_ids)
    tenant_scope = org_id or f"personal:{user.user_id}"

    # Always return fresh org-scoped compliance rates so Dashboard and Regulatory Autopilot stay 100% identical
    assessments = await assess_compliance(db, org_id=org_id, agent_ids=agent_ids, evidence=evidence)
    return [_serialize_assessment(a, tenant_scope, evidence) for a in assessments]


@router.post("/reassess")
async def reassess(user: User = Depends(require_operator_access), db: AsyncSession = Depends(get_db)):
    org_id = await get_user_org_id(user, db)
    agent_ids = await get_user_agent_ids(user, db)
    evidence = await _gather_evidence_summary(db, org_id=org_id, agent_ids=agent_ids)
    results = await assess_compliance(db, org_id=org_id, agent_ids=agent_ids, evidence=evidence)
    return {"assessed": len(results), "evidence_summary": evidence}


@router.get("/export/{regulation_id}")
async def export_report(regulation_id: str, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    org_id = await get_user_org_id(user, db)
    agent_ids = await get_user_agent_ids(user, db)
    evidence = await _gather_evidence_summary(db, org_id=org_id, agent_ids=agent_ids)
    tenant_scope = org_id or f"personal:{user.user_id}"

    stmt = select(RegulatoryAssessment).where(RegulatoryAssessment.regulation_id == regulation_id)
    if org_id:
        stmt = stmt.where(RegulatoryAssessment.org_id == org_id)
    else:
        stmt = stmt.where(RegulatoryAssessment.org_id.is_(None))
    result = await db.execute(stmt)
    assessment = result.scalars().first()
    if not assessment:
        return {"error": "Assessment not found. Run /api/regulatory first."}
    return {
        "report_type": "Compliance Assessment",
        "assessment_id": assessment.assessment_id,
        "tenant_scope": tenant_scope,
        "regulation_id": assessment.regulation_id,
        "regulation": assessment.regulation_name,
        "generated_at": str(assessment.assessed_at),
        "exported_at": datetime.now(timezone.utc).isoformat(),
        "organization": tenant_scope,
        "compliance_rate": f"{assessment.compliance_rate}%",
        "evidence_count": evidence["agents"] + evidence["events"],
        "evidence_summary": evidence,
        "scoring_definition": SCORING_DEFINITION,
        "requirements": assessment.requirements,
    }
