"""MCP Security Gateway — Server Registry, Tool Poisoning Scanner, and JSON-RPC 2.0 Proxy."""

import json
from typing import Any
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from database import get_db
from models import (
    Agent, AuditLog, Violation, ApprovalRequest, McpServer,
    RiskLevel, AlertType, AgentStatus, ApprovalStatus, User,
)
from auth import get_current_user
from schemas import EventCreate
from routers.user_scope import get_user_org_id, get_user_agent_ids, require_operator_access
from routers.events import _authorize_event_ingestion, _attach_org_chain_hash
from routers.policies import ensure_org_default_policies, evaluate_policy_rows
from engines.permission_engine import check_permissions, has_critical_violation, has_blocking_violation
from engines.incident_engine import create_incident
from engines.security_firewall import (
    redact_sensitive_data,
    scan_prompt_and_tool_injection,
    scan_mcp_tool_definitions,
)
from engines.alert_engine import dispatch_alert
from engines.crypto_receipts import sign_decision_receipt
from engines.url_guard import validate_endpoint_descriptor, safe_post

router = APIRouter(prefix="/api/mcp", tags=["mcp-gateway"])


class McpServerCreate(BaseModel):
    name: str
    endpoint_url: str
    transport: str = "http-jsonrpc"
    allowed_tools: list[str] = []


class McpScanRequest(BaseModel):
    server_id: str | None = None
    tools: list[dict[str, Any]] = []


class McpRpcRequest(BaseModel):
    jsonrpc: str = "2.0"
    id: str | int | None = 1
    method: str
    params: dict[str, Any] = {}
    agent_id: str | None = None
    server_id: str | None = None
    forward: bool = False


@router.get("/servers")
async def list_mcp_servers(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    org_id = await get_user_org_id(user, db)
    stmt = select(McpServer).where(McpServer.org_id == org_id if org_id else McpServer.org_id.is_(None)).order_by(McpServer.created_at.desc())
    rows = (await db.execute(stmt)).scalars().all()
    return [
        {
            "server_id": r.server_id,
            "name": r.name,
            "endpoint_url": r.endpoint_url,
            "transport": r.transport,
            "allowed_tools": r.allowed_tools or [],
            "scan_status": r.scan_status,
            "poison_findings": r.poison_findings or [],
            "enabled": r.enabled,
            "created_at": str(r.created_at),
        }
        for r in rows
    ]


@router.post("/servers", status_code=201)
async def register_mcp_server(
    req: McpServerCreate,
    user: User = Depends(require_operator_access),
    db: AsyncSession = Depends(get_db),
):
    org_id = await get_user_org_id(user, db)
    endpoint_url = req.endpoint_url.strip()
    validate_endpoint_descriptor(endpoint_url, label="MCP endpoint URL")
    srv = McpServer(
        org_id=org_id,
        created_by=user.user_id,
        name=req.name.strip(),
        endpoint_url=endpoint_url,
        transport=req.transport.strip() or "http-jsonrpc",
        allowed_tools=req.allowed_tools,
    )
    db.add(srv)
    await db.commit()
    await db.refresh(srv)
    return {
        "server_id": srv.server_id,
        "name": srv.name,
        "endpoint_url": srv.endpoint_url,
        "transport": srv.transport,
        "allowed_tools": srv.allowed_tools or [],
        "scan_status": srv.scan_status,
    }


@router.delete("/servers/{server_id}")
async def delete_mcp_server(
    server_id: str,
    user: User = Depends(require_operator_access),
    db: AsyncSession = Depends(get_db),
):
    org_id = await get_user_org_id(user, db)
    srv = await db.get(McpServer, server_id)
    if not srv or srv.org_id != org_id:
        raise HTTPException(404, "MCP server not found")
    await db.delete(srv)
    await db.commit()
    return {"message": "MCP server deleted"}


@router.post("/scan-tools")
async def scan_mcp_tools(
    req: McpScanRequest,
    user: User = Depends(require_operator_access),
    db: AsyncSession = Depends(get_db),
):
    """Scan MCP tools/list schemas for tool poisoning, hidden instructions, and SSRF/RCE vectors."""
    report = scan_mcp_tool_definitions(req.tools)
    if req.server_id:
        org_id = await get_user_org_id(user, db)
        srv = await db.get(McpServer, req.server_id)
        if not srv or srv.org_id != org_id:
            raise HTTPException(404, "MCP server not found")
        srv.scan_status = report["status"].lower()
        srv.poison_findings = report["findings"]
        await db.commit()
    return report


@router.post("/rpc")
async def mcp_jsonrpc_gateway(
    req: McpRpcRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    """
    Inline MCP Security Gateway (JSON-RPC 2.0):
    Enforces agent identity, server allowlists, injection firewall, secret redaction,
    audit hash chaining, and Ed25519 decision receipts before tool dispatch.
    """
    caller_org_id, caller_user = await _authorize_event_ingestion(request, db, required_scope="mcp:invoke")

    if req.method == "tools/list":
        srv = await db.get(McpServer, req.server_id) if req.server_id else None
        if srv and caller_org_id and caller_org_id != "__legacy__" and srv.org_id != caller_org_id:
            raise HTTPException(403, "MCP server belongs to another organization")
        tools = req.params.get("tools", [])
        scan_report = scan_mcp_tool_definitions(tools)
        if srv and tools:
            srv.scan_status = scan_report["status"].lower()
            srv.poison_findings = scan_report["findings"]
            await db.commit()
        return {"jsonrpc": "2.0", "id": req.id, "result": scan_report}

    if req.method != "tools/call":
        return {"jsonrpc": "2.0", "id": req.id, "error": {"code": -32601, "message": f"Unsupported MCP method '{req.method}'"}}

    agent_id = req.agent_id or str(req.params.get("agent_id", "")).strip()
    tool_name = str(req.params.get("name", "")).strip()
    arguments = req.params.get("arguments", {})
    if not agent_id or not tool_name:
        return {"jsonrpc": "2.0", "id": req.id, "error": {"code": -32602, "message": "tools/call requires agent_id and params.name"}}

    agent = await db.get(Agent, agent_id)
    if not agent:
        raise HTTPException(403, "Unregistered agent — MCP tool call blocked")
    if caller_org_id and caller_org_id != "__legacy__" and agent.org_id != caller_org_id:
        raise HTTPException(403, "API key does not have permission for this agent")
    if caller_user:
        allowed_ids = await get_user_agent_ids(caller_user, db)
        if agent.agent_id not in allowed_ids:
            raise HTTPException(403, "User does not have access to this agent")

    srv = await db.get(McpServer, req.server_id) if req.server_id else None
    if srv:
        if srv.org_id != agent.org_id:
            raise HTTPException(403, "MCP server does not belong to agent's organization")
        if not srv.enabled:
            return {"jsonrpc": "2.0", "id": req.id, "error": {"code": -32003, "message": "MCP server disabled by administrator"}}
        if srv.allowed_tools and tool_name not in srv.allowed_tools:
            return {"jsonrpc": "2.0", "id": req.id, "error": {"code": -32003, "message": f"Tool '{tool_name}' is not allowlisted on MCP server '{srv.name}'"}}

    raw_args = json.dumps(arguments, sort_keys=True) if isinstance(arguments, (dict, list)) else str(arguments)
    clean_args, redaction_tags = redact_sensitive_data(raw_args)

    ev = EventCreate(
        agent_id=agent.agent_id,
        agent_name=agent.agent_name,
        task_description=f"MCP tools/call {tool_name}",
        tool_used=tool_name,
        input_data=clean_args,
        confidence_score=1.0,
    )
    violations = await check_permissions(db, agent, ev)
    for item in scan_prompt_and_tool_injection(raw_args, source=f"mcp_args:{tool_name}"):
        violations.append(Violation(
            agent_id=agent.agent_id,
            violation_type=item["type"],
            description=f"[MCP Firewall] {item['detail']}",
            severity=RiskLevel.CRITICAL if item["severity"] == "CRITICAL" else RiskLevel.HIGH,
            action_taken="BLOCKED",
        ))

    # Evaluate declarative org GovernancePolicy rules (full parity with REST /api/agent/event)
    policy_rows = await ensure_org_default_policies(db, agent.org_id)
    existing_types = {v.violation_type for v in violations}
    policy_hitl_reason = ""
    policy_evals = evaluate_policy_rows(policy_rows, {
        "agent_id": agent.agent_id,
        "tool": tool_name,
        "task": ev.task_description,
        "confidence": 1.0,
        "tokens": 0,
        "duration_ms": 0,
        "cost_usd": 0.0,
        "allowed_tools": agent.allowed_tools or [],
        "allowed_data_sources": agent.allowed_data_sources or [],
        "max_token_budget": agent.max_token_budget,
        "actions_last_hour": 0,
    })
    for pv in policy_evals:
        act = pv.action.upper()
        if act == "REQUIRE_APPROVAL":
            if not policy_hitl_reason:
                policy_hitl_reason = f"Policy '{pv.rule_name}': {pv.message}"
            continue
        if act in ("BLOCK", "KILL", "WARN", "THROTTLE"):
            vtype = f"POLICY_{pv.rule_name.upper().replace(' ', '_')[:64]}"
            if "tool" in pv.rule_name.lower() and "TOOL_PERMISSION_DENIED" in existing_types:
                continue
            sev = RiskLevel.CRITICAL if act == "KILL" else (
                RiskLevel.HIGH if pv.severity.upper() == "HIGH" else RiskLevel.MEDIUM
            )
            violations.append(Violation(
                agent_id=agent.agent_id,
                violation_type=vtype,
                description=f"[{pv.policy_file}] {pv.message or pv.rule_name}",
                severity=sev,
                action_taken="BLOCKED" if act in ("BLOCK", "KILL") else "FLAGGED",
            ))

    if violations and has_critical_violation(violations):
        for v in violations:
            db.add(v)
        agent.total_violations += len(violations)
        incident = await create_incident(
            db, agent, violations[0].violation_type,
            {"task": ev.task_description, "tool": tool_name, "protocol": "mcp"},
        )
        await dispatch_alert(
            db, AlertType.INCIDENT, agent.agent_id,
            f"CRITICAL MCP violation — agent locked. Incident: {incident.incident_id}",
            RiskLevel.CRITICAL, "PROCESS_TERMINATED + AGENT_LOCKED",
            "Review incident and manually unlock agent",
        )
        await db.commit()
        return {
            "jsonrpc": "2.0",
            "id": req.id,
            "error": {
                "code": -32003,
                "message": f"CRITICAL MCP violation — agent locked. Incident: {incident.incident_id}",
                "data": {"violation_type": violations[0].violation_type, "redacted_fields": redaction_tags},
            },
        }

    if violations and has_blocking_violation(violations):
        for v in violations:
            db.add(v)
        agent.total_violations += len(violations)
        await dispatch_alert(
            db, AlertType.VIOLATION, agent.agent_id,
            f"MCP tool call '{tool_name}' blocked: {violations[0].description}",
            RiskLevel.HIGH, "BLOCKED", "Review MCP firewall event",
        )
        await db.commit()
        return {
            "jsonrpc": "2.0",
            "id": req.id,
            "error": {
                "code": -32003,
                "message": f"Blocked by Velyrion MCP Policy: {violations[0].description}",
                "data": {"violation_type": violations[0].violation_type, "redacted_fields": redaction_tags},
            },
        }

    # Check HITL triggers (GovernancePolicy REQUIRE_APPROVAL or agent.requires_human_approval_for)
    hitl_required = bool(policy_hitl_reason) or any(
        t.lower() in tool_name.lower() for t in (agent.requires_human_approval_for or [])
    )
    if hitl_required:
        reason = policy_hitl_reason or f"MCP tool '{tool_name}' requires human approval"
        approval = ApprovalRequest(
            agent_id=agent.agent_id,
            task_description=f"MCP tools/call {tool_name}",
            action_context=clean_args[:200],
            reason=reason,
            status=ApprovalStatus.PENDING,
        )
        db.add(approval)
        await db.flush()
        await dispatch_alert(
            db, AlertType.HITL_REQUIRED, agent.agent_id,
            f"MCP human approval required: {reason}",
            RiskLevel.MEDIUM, "PAUSED_PENDING_APPROVAL",
            "Review and approve/reject pending MCP tool call",
        )
        audit = AuditLog(
            agent_id=agent.agent_id,
            agent_name=agent.agent_name,
            task_description=f"MCP tools/call {tool_name}",
            tool_used=tool_name,
            input_data=clean_args[:1000],
            output_data="PAUSED_PENDING_APPROVAL",
            human_in_loop=True,
            risk_level=RiskLevel.MEDIUM,
        )
        db.add(audit)
        await db.flush()
        await _attach_org_chain_hash(db, audit, agent)
        await db.commit()
        receipt = sign_decision_receipt({
            "decision": "REQUIRE_APPROVAL",
            "protocol": "mcp",
            "event_id": audit.event_id,
            "approval_id": approval.request_id,
            "agent_id": agent.agent_id,
            "tool_used": tool_name,
            "event_hash": audit.event_hash,
            "redacted_fields": redaction_tags,
        })
        return {
            "jsonrpc": "2.0",
            "id": req.id,
            "error": {
                "code": -32004,
                "message": "Human-in-the-loop approval required before executing MCP tool",
                "data": {
                    "approval_id": approval.request_id,
                    "event_id": audit.event_id,
                    "velyrion_receipt": receipt,
                },
            },
        }

    upstream_result: Any = {"status": "authorized_for_dispatch", "tool": tool_name}
    if req.forward and srv and srv.endpoint_url.startswith(("http://", "https://")):
        # Strict SSRF check + DNS-pinned IP + redirects disabled before live upstream dispatch
        resp = await safe_post(
            srv.endpoint_url,
            json={"jsonrpc": "2.0", "id": req.id, "method": "tools/call", "params": {"name": tool_name, "arguments": arguments}},
            timeout=10,
            label="MCP endpoint URL",
        )
        upstream_result = resp.json()

    audit = AuditLog(
        agent_id=agent.agent_id,
        agent_name=agent.agent_name,
        task_description=f"MCP tools/call {tool_name}",
        tool_used=tool_name,
        input_data=clean_args[:1000],
        output_data="MCP call governed",
        risk_level=RiskLevel.LOW,
    )
    db.add(audit)
    await db.flush()
    await _attach_org_chain_hash(db, audit, agent)
    agent.total_actions += 1
    await db.commit()

    receipt = sign_decision_receipt({
        "decision": "ALLOW",
        "protocol": "mcp",
        "event_id": audit.event_id,
        "agent_id": agent.agent_id,
        "tool_used": tool_name,
        "event_hash": audit.event_hash,
        "redacted_fields": redaction_tags,
    })
    return {
        "jsonrpc": "2.0",
        "id": req.id,
        "result": {
            "allowed": True,
            "event_id": audit.event_id,
            "event_hash": audit.event_hash,
            "redacted_fields": redaction_tags,
            "velyrion_receipt": receipt,
            "upstream": upstream_result,
        },
    }
