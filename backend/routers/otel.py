"""OpenTelemetry GenAI (gen_ai.*) Trace Ingestion & Lineage Router."""

from typing import Any
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func
from database import get_db
from models import Agent, AuditLog, OtelSpan, RiskLevel, User
from auth import get_current_user
from routers.user_scope import get_user_org_id, get_user_agent_ids
from routers.events import _authorize_event_ingestion, _attach_org_chain_hash
from engines.security_firewall import redact_sensitive_data

router = APIRouter(prefix="/api/otel", tags=["opentelemetry"])


class SimpleOtelSpanIn(BaseModel):
    trace_id: str
    span_id: str
    parent_span_id: str | None = None
    agent_id: str
    operation_name: str = "gen_ai.agent.action"
    gen_ai_system: str = "custom"
    model: str = ""
    tool_name: str = ""
    task_description: str = ""
    input_tokens: int = 0
    output_tokens: int = 0
    latency_ms: int = 0
    status_code: str = "OK"
    attributes: dict[str, Any] = {}


class OtelIngestPayload(BaseModel):
    spans: list[SimpleOtelSpanIn] = []
    resourceSpans: list[dict[str, Any]] = []


def _extract_otlp_attr(attrs: list[dict[str, Any]], key: str, default: Any = "") -> Any:
    for item in attrs:
        if item.get("key") == key:
            val = item.get("value", {})
            for k in ("stringValue", "intValue", "doubleValue", "boolValue"):
                if k in val:
                    return val[k]
    return default


def _normalize_otlp_spans(payload: OtelIngestPayload) -> list[SimpleOtelSpanIn]:
    out = list(payload.spans)
    for res_span in payload.resourceSpans:
        res_attrs = res_span.get("resource", {}).get("attributes", [])
        default_agent = str(_extract_otlp_attr(res_attrs, "gen_ai.agent.id", _extract_otlp_attr(res_attrs, "service.name", "")))
        for scope_span in res_span.get("scopeSpans", []):
            for sp in scope_span.get("spans", []):
                attrs = sp.get("attributes", [])
                agent_id = str(_extract_otlp_attr(attrs, "gen_ai.agent.id", default_agent))
                op_name = str(sp.get("name") or _extract_otlp_attr(attrs, "gen_ai.operation.name", "gen_ai.agent.action"))
                start_ns = int(sp.get("startTimeUnixNano", 0) or 0)
                end_ns = int(sp.get("endTimeUnixNano", 0) or 0)
                latency_ms = max(0, (end_ns - start_ns) // 1_000_000) if end_ns > start_ns else 0
                raw_attrs = {a.get("key", ""): a.get("value") for a in attrs if a.get("key")}
                out.append(SimpleOtelSpanIn(
                    trace_id=str(sp.get("traceId", "")),
                    span_id=str(sp.get("spanId", "")),
                    parent_span_id=sp.get("parentSpanId"),
                    agent_id=agent_id,
                    operation_name=op_name,
                    gen_ai_system=str(_extract_otlp_attr(attrs, "gen_ai.system", "custom")),
                    model=str(_extract_otlp_attr(attrs, "gen_ai.request.model", "")),
                    tool_name=str(_extract_otlp_attr(attrs, "gen_ai.tool.name", op_name)),
                    task_description=f"OTel {op_name}",
                    input_tokens=int(_extract_otlp_attr(attrs, "gen_ai.usage.input_tokens", 0) or 0),
                    output_tokens=int(_extract_otlp_attr(attrs, "gen_ai.usage.output_tokens", 0) or 0),
                    latency_ms=latency_ms,
                    status_code=str(sp.get("status", {}).get("code", "OK")),
                    attributes=raw_attrs,
                ))
    return out


@router.post("/v1/traces", status_code=202)
async def ingest_otel_traces(
    payload: OtelIngestPayload,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    """Ingest OpenTelemetry GenAI spans (OTLP/JSON or simplified GenAI JSON) into Velyrion."""
    caller_org_id, caller_user = await _authorize_event_ingestion(request, db)
    allowed_ids = set(await get_user_agent_ids(caller_user, db)) if caller_user else None

    spans = _normalize_otlp_spans(payload)
    if not spans:
        raise HTTPException(400, "No OpenTelemetry spans provided")

    accepted = 0
    for sp in spans:
        agent = await db.get(Agent, sp.agent_id)
        if not agent:
            raise HTTPException(403, f"Unregistered agent '{sp.agent_id}' in OTel span")
        if caller_org_id and caller_org_id != "__legacy__" and agent.org_id != caller_org_id:
            raise HTTPException(403, "API key does not have access to span agent")
        if allowed_ids is not None and agent.agent_id not in allowed_ids:
            raise HTTPException(403, "User does not have access to span agent")

        clean_task, _ = redact_sensitive_data(sp.task_description or sp.operation_name)
        total_tokens = max(0, sp.input_tokens + sp.output_tokens)

        row = OtelSpan(
            org_id=agent.org_id,
            trace_id=sp.trace_id,
            span_id=sp.span_id,
            parent_span_id=sp.parent_span_id,
            agent_id=agent.agent_id,
            operation_name=sp.operation_name,
            gen_ai_system=sp.gen_ai_system,
            model=sp.model,
            tool_name=sp.tool_name or sp.operation_name,
            input_tokens=sp.input_tokens,
            output_tokens=sp.output_tokens,
            latency_ms=sp.latency_ms,
            status_code=sp.status_code,
            attributes=sp.attributes,
        )
        db.add(row)

        audit = AuditLog(
            agent_id=agent.agent_id,
            agent_name=agent.agent_name,
            task_description=clean_task,
            tool_used=sp.tool_name or sp.operation_name,
            input_data=f"trace={sp.trace_id} span={sp.span_id}",
            output_data=f"model={sp.model or 'n/a'} status={sp.status_code}",
            duration_ms=sp.latency_ms,
            token_cost=total_tokens,
            risk_level=RiskLevel.LOW,
        )
        db.add(audit)
        await db.flush()
        await _attach_org_chain_hash(db, audit, agent)
        agent.tokens_used += total_tokens
        agent.total_actions += 1
        accepted += 1

    await db.commit()
    return {"accepted_spans": accepted, "status": "PARTIAL_SUCCESS" if accepted < len(spans) else "OK"}


@router.get("/traces")
async def list_otel_traces(
    limit: int = 50,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """List distinct OpenTelemetry GenAI traces scoped to the caller's organization."""
    org_id = await get_user_org_id(user, db)
    agent_ids = await get_user_agent_ids(user, db)
    if not agent_ids:
        return []
    stmt = (
        select(
            OtelSpan.trace_id,
            func.count(OtelSpan.id).label("span_count"),
            func.sum(OtelSpan.input_tokens + OtelSpan.output_tokens).label("total_tokens"),
            func.max(OtelSpan.latency_ms).label("max_latency_ms"),
            func.max(OtelSpan.created_at).label("last_seen"),
        )
        .where(OtelSpan.agent_id.in_(agent_ids))
    )
    if org_id:
        stmt = stmt.where(OtelSpan.org_id == org_id)
    stmt = stmt.group_by(OtelSpan.trace_id).order_by(func.max(OtelSpan.created_at).desc()).limit(limit)
    rows = (await db.execute(stmt)).all()
    return [
        {
            "trace_id": r.trace_id,
            "span_count": int(r.span_count or 0),
            "total_tokens": int(r.total_tokens or 0),
            "max_latency_ms": int(r.max_latency_ms or 0),
            "last_seen": str(r.last_seen),
        }
        for r in rows
    ]


@router.get("/traces/{trace_id}")
async def get_otel_trace_detail(
    trace_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Inspect all GenAI spans belonging to one trace_id within the caller's org."""
    agent_ids = await get_user_agent_ids(user, db)
    if not agent_ids:
        raise HTTPException(404, "Trace not found")
    stmt = (
        select(OtelSpan)
        .where(OtelSpan.trace_id == trace_id, OtelSpan.agent_id.in_(agent_ids))
        .order_by(OtelSpan.created_at.asc())
    )
    spans = (await db.execute(stmt)).scalars().all()
    if not spans:
        raise HTTPException(404, "Trace not found")
    return [
        {
            "id": s.id,
            "trace_id": s.trace_id,
            "span_id": s.span_id,
            "parent_span_id": s.parent_span_id,
            "agent_id": s.agent_id,
            "operation_name": s.operation_name,
            "gen_ai_system": s.gen_ai_system,
            "model": s.model,
            "tool_name": s.tool_name,
            "input_tokens": s.input_tokens,
            "output_tokens": s.output_tokens,
            "latency_ms": s.latency_ms,
            "status_code": s.status_code,
            "attributes": s.attributes,
            "created_at": str(s.created_at),
        }
        for s in spans
    ]
