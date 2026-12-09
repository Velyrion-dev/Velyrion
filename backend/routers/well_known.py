"""Well-Known Protocol Endpoints — Ed25519 JWKS, Google A2A Agent Card, Offline Receipt Verify, & Firewall Scan."""

import os
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession
from database import get_db
from models import Agent, AgentFlow, User
from auth import get_current_user
from routers.user_scope import get_user_org_id, get_user_agent_ids, require_operator_access
from engines.crypto_receipts import get_public_jwks, sign_decision_receipt, verify_decision_receipt
from engines.security_firewall import (
    redact_sensitive_data,
    scan_prompt_and_tool_injection,
    scan_mcp_tool_definitions,
)

router = APIRouter(tags=["protocols"])


@router.get("/.well-known/jwks.json")
async def well_known_jwks():
    """Public RFC 8037 Ed25519 JWKS for offline verification of Velyrion decision receipts."""
    return get_public_jwks()


@router.get("/.well-known/agent-card.json")
async def well_known_a2a_agent_card(request: Request):
    """Google A2A Protocol Agent Card describing Velyrion governance & delegation capabilities."""
    base_url = os.getenv("FRONTEND_URL", str(request.base_url).rstrip("/")).rstrip("/")
    api_url = str(request.base_url).rstrip("/")
    return {
        "name": "VELYRION Agent Governance Gateway",
        "description": "Zero-trust runtime policy firewall, MCP security proxy, OTel GenAI ledger, and Ed25519 decision authority.",
        "url": api_url,
        "documentationUrl": f"{base_url}/docs",
        "version": "3.0.0",
        "protocolVersion": "1.0",
        "capabilities": {
            "streaming": True,
            "pushNotifications": True,
            "mcpSecurityProxy": True,
            "otelGenAiIngestion": True,
            "ed25519DecisionReceipts": True,
            "leastPrivilegeDelegation": True,
        },
        "securitySchemes": {
            "apiKey": {"type": "apiKey", "in": "header", "name": "x-api-key"},
            "bearerAuth": {"type": "http", "scheme": "bearer", "bearerFormat": "JWT / vlr_sk_"},
        },
        "skills": [
            {
                "id": "policy_evaluate",
                "name": "Pre-Execution Policy Evaluation",
                "description": "Evaluate agent tool execution before running side effects and issue signed Ed25519 receipts.",
            },
            {
                "id": "mcp_tool_proxy",
                "name": "MCP Security Gateway (tools/list & tools/call)",
                "description": "Scan MCP tools for poisoning and enforce per-agent tool allowlists inline.",
            },
            {
                "id": "a2a_delegate",
                "name": "Least-Privilege A2A Delegation",
                "description": "Verify and sign attenuated multi-agent task delegation without privilege escalation.",
            },
        ],
    }


class ReceiptVerifyRequest(BaseModel):
    receipt: str


@router.post("/api/receipts/verify")
async def verify_receipt_endpoint(req: ReceiptVerifyRequest):
    """Verify a signed Ed25519 decision receipt against Velyrion's public JWK."""
    try:
        claims = verify_decision_receipt(req.receipt)
        return {"valid": True, "claims": claims}
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Receipt verification failed: {exc}")


class FirewallScanRequest(BaseModel):
    text: str = ""
    source: str = "input"
    mcp_tools: list[dict] = []


@router.post("/api/firewall/scan")
async def standalone_firewall_scan(
    req: FirewallScanRequest,
    user: User = Depends(get_current_user),
):
    """Run prompt/RCE/SSRF firewall inspection, secret/PII redaction preview, and MCP tool-poisoning scan."""
    redacted_text, redaction_tags = redact_sensitive_data(req.text)
    injection_findings = scan_prompt_and_tool_injection(req.text, source=req.source)
    mcp_scan = scan_mcp_tool_definitions(req.mcp_tools) if req.mcp_tools else None
    blocked = any(f["severity"] in ("HIGH", "CRITICAL") for f in injection_findings) or (
        mcp_scan is not None and mcp_scan["poisoned_count"] > 0
    )
    return {
        "allowed": not blocked,
        "redacted_text": redacted_text,
        "redaction_tags": redaction_tags,
        "injection_findings": injection_findings,
        "mcp_tool_scan": mcp_scan,
    }


class A2ADelegateRequest(BaseModel):
    from_agent_id: str
    to_agent_id: str
    task: str
    delegated_tools: list[str] = []


@router.post("/api/a2a/delegate")
async def issue_a2a_delegation(
    req: A2ADelegateRequest,
    user: User = Depends(require_operator_access),
    db: AsyncSession = Depends(get_db),
):
    """Issue a least-privilege Ed25519 A2A delegation token between two agents in the caller's org."""
    org_id = await get_user_org_id(user, db)
    allowed_ids = set(await get_user_agent_ids(user, db))
    if req.from_agent_id not in allowed_ids or req.to_agent_id not in allowed_ids:
        raise HTTPException(status_code=403, detail="Both agents must belong to your organization")

    src = await db.get(Agent, req.from_agent_id)
    dst = await db.get(Agent, req.to_agent_id)
    if not src or not dst:
        raise HTTPException(status_code=404, detail="Source or target agent not found")

    src_tools = set(src.allowed_tools or [])
    dst_tools = set(dst.allowed_tools or [])
    requested = set(req.delegated_tools or [])

    # Enforce strict least privilege: cannot delegate tools the source agent does not hold
    if src_tools and requested and not requested.issubset(src_tools):
        forbidden = sorted(requested - src_tools)
        raise HTTPException(
            status_code=403,
            detail=f"Privilege escalation blocked: source agent cannot delegate tools {forbidden}",
        )

    effective_tools = sorted(requested or (src_tools & dst_tools) or src_tools)
    inj = scan_prompt_and_tool_injection(req.task, source="a2a_task")
    if inj:
        raise HTTPException(status_code=403, detail=f"Delegation blocked by firewall: {inj[0]['detail']}")

    flow = AgentFlow(
        from_agent_id=src.agent_id,
        to_agent_id=dst.agent_id,
        action=f"A2A_DELEGATE: {req.task[:180]}",
        status="governed",
    )
    db.add(flow)
    await db.commit()

    delegation_token = sign_decision_receipt(
        {
            "typ": "a2a-delegation",
            "org_id": org_id,
            "sub": src.agent_id,
            "aud": dst.agent_id,
            "delegated_tools": effective_tools,
            "flow_id": flow.flow_id,
        },
        ttl_seconds=900,
    )
    return {
        "flow_id": flow.flow_id,
        "from_agent_id": src.agent_id,
        "to_agent_id": dst.agent_id,
        "attenuated_tools": effective_tools,
        "delegation_token": delegation_token,
    }
