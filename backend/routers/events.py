"""Event Logging Router — SDK event ingestion with auth, policy evaluation, anomaly detection, and org-scoped audit chain."""

import asyncio
import os
from datetime import datetime, timedelta
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func, text
from database import get_db, _is_postgres
from models import (
    Agent, AuditLog, Violation, ApprovalRequest, RiskLevel,
    AlertType, AgentStatus, ApprovalStatus, User,
)
from schemas import EventCreate, EventResponse
from engines.permission_engine import check_permissions, has_critical_violation, has_blocking_violation
from engines.anomaly_engine import detect_anomalies
from engines.incident_engine import create_incident
from engines.alert_engine import dispatch_alert
from engines.crypto_chain import compute_event_hash, GENESIS_HASH
from engines.security_firewall import redact_sensitive_data, scan_prompt_and_tool_injection
from engines.crypto_receipts import sign_decision_receipt
from ws_manager import ws_manager
from jwt import InvalidTokenError as JWTError
from auth import (
    get_current_user, decode_token, assert_org_active,
    assert_user_and_org_active, load_user_with_membership,
)
from routers.user_scope import get_user_agent_ids, get_user_org_id, get_admin_org_id_if_full_access
from routers.api_keys import resolve_sdk_org_id
from routers.policies import ensure_org_default_policies, evaluate_policy_rows

router = APIRouter(prefix="/api", tags=["events"])


def _severity_to_risk(sev: str) -> RiskLevel:
    try:
        return RiskLevel(sev.upper())
    except ValueError:
        return RiskLevel.MEDIUM


_LOCAL_CHAIN_LOCKS: dict[str, asyncio.Lock] = {}


async def _attach_org_chain_hash(db: AsyncSession, audit: AuditLog, agent: Agent) -> None:
    """
    Compute SHA-256 hash linked to the previous event within the same organization.
    Uses PostgreSQL transaction-scoped advisory locks (`pg_advisory_xact_lock`) or per-org
    asyncio locks on SQLite to prevent concurrent ingestion from forking the chain.
    """
    lock_key = f"velyrion_chain:{agent.org_id or agent.agent_id}"
    if _is_postgres:
        await db.execute(text("SELECT pg_advisory_xact_lock(hashtext(:k))"), {"k": lock_key})
        await _compute_and_set_chain_hash(db, audit, agent)
    else:
        lock = _LOCAL_CHAIN_LOCKS.setdefault(lock_key, asyncio.Lock())
        async with lock:
            await _compute_and_set_chain_hash(db, audit, agent)


async def _compute_and_set_chain_hash(db: AsyncSession, audit: AuditLog, agent: Agent) -> None:
    if agent.org_id:
        org_agent_ids = [
            row[0]
            for row in (
                await db.execute(select(Agent.agent_id).where(Agent.org_id == agent.org_id))
            ).all()
        ]
    else:
        org_agent_ids = [agent.agent_id]

    last_event = await db.execute(
        select(AuditLog)
        .where(
            AuditLog.event_id != audit.event_id,
            AuditLog.agent_id.in_(org_agent_ids),
        )
        .order_by(AuditLog.timestamp.desc())
        .limit(1)
    )
    prev = last_event.scalar_one_or_none()
    prev_hash = prev.event_hash if prev and prev.event_hash else GENESIS_HASH

    audit.previous_hash = prev_hash
    audit.event_hash = compute_event_hash(
        event_id=audit.event_id,
        timestamp=audit.timestamp.isoformat(),
        agent_id=audit.agent_id,
        task_description=audit.task_description,
        tool_used=audit.tool_used,
        token_cost=audit.token_cost,
        risk_level=audit.risk_level.value if hasattr(audit.risk_level, "value") else str(audit.risk_level),
        previous_hash=prev_hash,
    )


async def _authorize_event_ingestion(
    request: Request,
    db: AsyncSession,
    required_scope: str = "events:write",
) -> tuple[str | None, User | None]:
    """Authenticate ingestion via `vlr_sk_` API key or Bearer JWT; enforce in production."""
    sdk_org_id = await resolve_sdk_org_id(request, db, required_scope=required_scope)
    if sdk_org_id:
        return sdk_org_id, None

    auth_hdr = request.headers.get("authorization", "").strip()
    if auth_hdr.lower().startswith("bearer "):
        token = auth_hdr[7:].strip()
        try:
            payload = decode_token(token)
        except (JWTError, ValueError):
            raise HTTPException(status_code=401, detail="Invalid or expired Bearer token")
        if payload.get("type") == "workload" and payload.get("org_id"):
            wl_org_id = str(payload["org_id"])
            await assert_org_active(wl_org_id, db)
            return wl_org_id, None
        if payload.get("type") == "access" and payload.get("sub"):
            user = await load_user_with_membership(payload["sub"], db)
            if user:
                await assert_user_and_org_active(user, db)
                org_id = await get_user_org_id(user, db)
                return org_id, user
        raise HTTPException(status_code=401, detail="Invalid credentials")

    import env_config
    if env_config.IS_STRICT or os.getenv("REQUIRE_SDK_AUTH", "").lower() == "true":
        raise HTTPException(status_code=401, detail="Authentication required: pass x-api-key or Bearer token")

    return None, None


@router.post("/agent/event", response_model=EventResponse, status_code=201)
async def ingest_event(
    event: EventCreate,
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),
):
    """
    Main ingestion endpoint — authenticates SDK/user, deduplicates idempotency keys, evaluates
    permissions and DB-persisted org policies, detects anomalies, and logs hash-chained audit records.
    """
    caller_org_id, caller_user = await _authorize_event_ingestion(request, db, required_scope="events:write")

    idem_key = (event.idempotency_key or request.headers.get("idempotency-key") or "").strip()[:128] or None
    if idem_key:
        existing_res = await db.execute(
            select(AuditLog).where(
                AuditLog.agent_id == event.agent_id,
                AuditLog.idempotency_key == idem_key,
            )
        )
        existing_audit = existing_res.scalar_one_or_none()
        if existing_audit:
            response.headers["X-Idempotent-Replay"] = "true"
            setattr(existing_audit, "idempotent_replay", True)
            return existing_audit

    # 1. Check agent exists & verify tenant ownership
    agent = await db.get(Agent, event.agent_id)
    if not agent:
        violation = Violation(
            agent_id=event.agent_id,
            violation_type="UNREGISTERED_AGENT",
            description=f"Unregistered agent '{event.agent_id}' attempted action: {event.task_description}",
            severity=RiskLevel.HIGH,
            action_taken="BLOCKED",
        )
        db.add(violation)
        await dispatch_alert(
            db, AlertType.VIOLATION, event.agent_id,
            "Unregistered agent action blocked",
            RiskLevel.HIGH, "BLOCKED",
            "Register the agent before allowing actions",
        )
        await db.commit()
        raise HTTPException(status_code=403, detail="Unregistered agent — action blocked")

    if caller_org_id and caller_org_id != "__legacy__":
        if agent.org_id and agent.org_id != caller_org_id:
            raise HTTPException(status_code=403, detail="API key does not have permission for this agent")
    if caller_user:
        allowed_ids = await get_user_agent_ids(caller_user, db)
        if agent.agent_id not in allowed_ids:
            raise HTTPException(status_code=403, detail="User does not have access to this agent")

    if not event.agent_name:
        event.agent_name = agent.agent_name

    # Redact secrets & PII before storing or broadcasting telemetry
    clean_input, input_tags = redact_sensitive_data(event.input_data)
    clean_output, output_tags = redact_sensitive_data(event.output_data)
    redacted_tags = sorted(set(input_tags + output_tags))
    event.input_data = clean_input
    event.output_data = clean_output

    # 2. Permission & custom DB policy checks + real-time Injection/RCE/SSRF firewall
    violations = await check_permissions(db, agent, event)
    policy_hitl_reason = ""

    for src_label, txt in (
        ("task_description", event.task_description),
        ("input_data", clean_input),
        ("output_data", clean_output),
    ):
        for finding in scan_prompt_and_tool_injection(txt, source=src_label):
            violations.append(Violation(
                agent_id=agent.agent_id,
                violation_type=finding["type"],
                description=f"[Firewall:{finding['source']}] {finding['detail']}",
                severity=_severity_to_risk(finding["severity"]),
                action_taken="BLOCKED",
            ))

    # Count recent actions in last hour for rate-limit rules
    one_hour_ago = datetime.utcnow() - timedelta(hours=1)
    actions_last_hour = (
        await db.execute(
            select(func.count()).select_from(AuditLog).where(
                AuditLog.agent_id == agent.agent_id,
                AuditLog.timestamp >= one_hour_ago,
            )
        )
    ).scalar() or 0

    policy_rows = await ensure_org_default_policies(db, agent.org_id)
    # Deduplicate against built-in permission checks so we don't double-penalize identical conditions
    existing_types = {v.violation_type for v in violations}
    policy_evals = evaluate_policy_rows(policy_rows, {
        "agent_id": agent.agent_id,
        "tool": event.tool_used,
        "task": event.task_description,
        "confidence": event.confidence_score,
        "tokens": event.token_cost,
        "duration_ms": event.duration_ms,
        "cost_usd": event.compute_cost_usd,
        "allowed_tools": agent.allowed_tools or [],
        "allowed_data_sources": agent.allowed_data_sources or [],
        "max_token_budget": agent.max_token_budget,
        "actions_last_hour": actions_last_hour,
    })

    for pv in policy_evals:
        act = pv.action.upper()
        if act == "REQUIRE_APPROVAL":
            if not policy_hitl_reason:
                policy_hitl_reason = f"Policy '{pv.rule_name}': {pv.message}"
            continue
        if act in ("BLOCK", "KILL", "WARN", "THROTTLE"):
            vtype = f"POLICY_{pv.rule_name.upper().replace(' ', '_')[:64]}"
            # Skip duplicate if built-in permission check already caught exact same rule category
            if "tool" in pv.rule_name.lower() and "TOOL_PERMISSION_DENIED" in existing_types:
                continue
            if "token" in pv.rule_name.lower() and "TOKEN_BUDGET_EXCEEDED" in existing_types:
                continue
            action_taken = "BLOCKED" if act in ("BLOCK", "KILL") else "FLAGGED"
            sev = RiskLevel.CRITICAL if act == "KILL" else _severity_to_risk(pv.severity)
            violations.append(Violation(
                agent_id=agent.agent_id,
                violation_type=vtype,
                description=f"[{pv.policy_file}] {pv.message or pv.rule_name}",
                severity=sev,
                action_taken=action_taken,
            ))

    risk_level = RiskLevel.LOW

    if violations:
        for v in violations:
            db.add(v)
        agent.total_violations += len(violations)

        severities = [v.severity for v in violations]
        if RiskLevel.CRITICAL in severities:
            risk_level = RiskLevel.CRITICAL
        elif RiskLevel.HIGH in severities:
            risk_level = RiskLevel.HIGH
        elif RiskLevel.MEDIUM in severities:
            risk_level = RiskLevel.MEDIUM

        if has_critical_violation(violations):
            incident = await create_incident(
                db, agent, violations[0].violation_type,
                {"task": event.task_description, "tool": event.tool_used},
            )
            await dispatch_alert(
                db, AlertType.INCIDENT, agent.agent_id,
                f"CRITICAL violation — agent locked. Incident: {incident.incident_id}",
                RiskLevel.CRITICAL, "PROCESS_TERMINATED + AGENT_LOCKED",
                "Review incident and manually unlock agent",
            )
            await db.commit()
            try:
                await ws_manager.broadcast_agent_locked(
                    agent.agent_id, agent.agent_name, violations[0].description,
                    org_id=agent.org_id, owner_id=agent.owner_id,
                )
            except Exception:
                pass
            raise HTTPException(
                status_code=403,
                detail=f"CRITICAL violation — agent locked. Incident: {incident.incident_id}"
            )

        if has_blocking_violation(violations):
            await dispatch_alert(
                db, AlertType.VIOLATION, agent.agent_id,
                f"Action blocked: {violations[0].description}",
                risk_level, "BLOCKED",
                "Review agent permissions",
            )
            audit = AuditLog(
                agent_id=agent.agent_id,
                idempotency_key=idem_key,
                agent_name=agent.agent_name,
                task_description=event.task_description,
                tool_used=event.tool_used,
                input_data=event.input_data,
                output_data=f"BLOCKED: {violations[0].description}",
                confidence_score=event.confidence_score,
                duration_ms=event.duration_ms,
                token_cost=event.token_cost,
                compute_cost_usd=event.compute_cost_usd,
                human_in_loop=event.human_in_loop,
                risk_level=risk_level,
            )
            db.add(audit)
            await db.flush()
            await _attach_org_chain_hash(db, audit, agent)
            await db.commit()
            await db.refresh(audit)
            raise HTTPException(status_code=403, detail=f"Action blocked: {violations[0].description}")

    # 3. Human-in-the-loop checks
    hitl_required = bool(policy_hitl_reason)
    hitl_reason = policy_hitl_reason

    if not hitl_required and agent.requires_human_approval_for:
        for trigger in agent.requires_human_approval_for:
            trigger_lower = trigger.lower()
            if trigger_lower in event.task_description.lower() or trigger_lower in event.tool_used.lower():
                hitl_required = True
                hitl_reason = f"Task matches HITL trigger: {trigger}"
                break

    if not hitl_required and event.confidence_score < 0.5:
        hitl_required = True
        hitl_reason = f"Confidence score ({event.confidence_score}) below 0.5 threshold"

    approval_id: str | None = None
    if hitl_required:
        approval = ApprovalRequest(
            agent_id=agent.agent_id,
            task_description=event.task_description,
            action_context=f'{{"tool": "{event.tool_used}", "input": "{event.input_data[:200]}"}}',
            reason=hitl_reason,
            status=ApprovalStatus.PENDING,
        )
        db.add(approval)
        await db.flush()
        approval_id = approval.request_id
        await dispatch_alert(
            db, AlertType.HITL_REQUIRED, agent.agent_id,
            f"Human approval required: {hitl_reason}",
            RiskLevel.MEDIUM, "PAUSED_PENDING_APPROVAL",
            "Review and approve/reject the pending action",
        )
        risk_level = RiskLevel.MEDIUM

    # 4. Determine risk level based on confidence
    if risk_level == RiskLevel.LOW:
        if event.confidence_score < 0.3:
            risk_level = RiskLevel.HIGH
        elif event.confidence_score < 0.6:
            risk_level = RiskLevel.MEDIUM

    # 5. Create immutable audit log entry with org-scoped cryptographic hash chain
    audit = AuditLog(
        agent_id=agent.agent_id,
        idempotency_key=idem_key,
        agent_name=agent.agent_name,
        task_description=event.task_description,
        tool_used=event.tool_used,
        input_data=event.input_data,
        output_data=event.output_data,
        confidence_score=event.confidence_score,
        duration_ms=event.duration_ms,
        token_cost=event.token_cost,
        compute_cost_usd=event.compute_cost_usd,
        human_in_loop=event.human_in_loop or hitl_required,
        risk_level=risk_level,
    )
    db.add(audit)
    await db.flush()
    await _attach_org_chain_hash(db, audit, agent)
    await db.flush()

    # 6. Anomaly detection
    anomalies = await detect_anomalies(db, agent, event, audit.event_id)
    for a in anomalies:
        db.add(a)
        await dispatch_alert(
            db, AlertType.ANOMALY, agent.agent_id,
            f"Anomaly detected: {a.description}",
            a.risk_level, "FLAGGED",
            "Investigate agent behavior",
        )

    # 7. Update agent stats
    agent.tokens_used += event.token_cost
    agent.total_cost_usd += event.compute_cost_usd
    agent.total_actions += 1

    await db.commit()
    await db.refresh(audit)

    # Issue offline-verifiable Ed25519 enforcement receipt
    receipt = sign_decision_receipt({
        "decision": "REQUIRE_APPROVAL" if hitl_required else "ALLOW",
        "event_id": audit.event_id,
        "agent_id": agent.agent_id,
        "org_id": agent.org_id,
        "approval_id": approval_id,
        "tool_used": audit.tool_used,
        "risk_level": audit.risk_level.value if hasattr(audit.risk_level, "value") else str(audit.risk_level),
        "event_hash": audit.event_hash,
        "redacted_fields": redacted_tags,
    })
    setattr(audit, "approval_id", approval_id)
    setattr(audit, "approval_status", "PENDING" if approval_id else None)
    setattr(audit, "decision_receipt", receipt)
    setattr(audit, "redacted_fields", redacted_tags)

    # 8. Broadcast to org-scoped WebSocket clients
    try:
        await ws_manager.broadcast_event(audit, org_id=agent.org_id, owner_id=agent.owner_id)
        for v in violations:
            await ws_manager.broadcast_violation(v, org_id=agent.org_id, owner_id=agent.owner_id)
        for a in anomalies:
            await ws_manager.broadcast_anomaly(a, org_id=agent.org_id, owner_id=agent.owner_id)
    except Exception:
        pass

    return audit


@router.get("/events", response_model=list[EventResponse])
async def list_events(
    agent_id: str | None = None,
    risk_level: str | None = None,
    limit: int = 100,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    admin_org_id = await get_admin_org_id_if_full_access(user, db)
    if admin_org_id:
        stmt = (
            select(AuditLog)
            .join(Agent, AuditLog.agent_id == Agent.agent_id)
            .where(Agent.org_id == admin_org_id)
            .order_by(AuditLog.timestamp.desc())
            .limit(limit)
        )
    else:
        agent_ids = await get_user_agent_ids(user, db)
        if not agent_ids:
            return []
        stmt = (
            select(AuditLog)
            .where(AuditLog.agent_id.in_(agent_ids))
            .order_by(AuditLog.timestamp.desc())
            .limit(limit)
        )
    if agent_id:
        stmt = stmt.where(AuditLog.agent_id == agent_id)
    if risk_level:
        stmt = stmt.where(AuditLog.risk_level == risk_level)
    result = await db.execute(stmt)
    return result.scalars().all()
