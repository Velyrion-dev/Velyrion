"""VELYRION — Agent Governance & Audit Intelligence System — FastAPI Backend.

Production-grade entry point with structured logging, error handling,
API key authentication, rate limiting, and CORS.
"""

import os
import time
import uuid
import logging
from contextlib import asynccontextmanager
from fastapi import FastAPI, Request, Response, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
import env_config
from database import init_db, DATABASE_URL

# ── Sentry Error Tracking ───────────────────────────────────────────────────────
SENTRY_DSN = os.getenv("SENTRY_DSN", "")
if SENTRY_DSN:
    import sentry_sdk
    sentry_sdk.init(
        dsn=SENTRY_DSN,
        traces_sample_rate=0.2,  # 20% of requests traced for performance
        profiles_sample_rate=0.1,
        environment=env_config.ENV_NAME,
        release=f"velyrion@3.0.0",
    )

from routers import agents, events, violations, anomalies, incidents, approvals, alerts, dashboard, reports, policies, controls, replay, webhooks, audit_proof, graph, predictions
from routers import governance_score, threat_intel, behavioral_dna, regulatory, trust_registry, trust_mesh, insurance_scoring, sandbox, war_room, multi_agent, copilot
from routers import auth as auth_router
from routers import org as org_router
from routers import platform_admin
from routers import api_keys
from routers import mcp_gateway, otel, well_known, workload_auth, billing
from ws_manager import ws_manager
from engines.rate_limiter import RateLimiter, resolve_client_ip
from engines.observability import (
    alert_notifier,
    client_ip_ctx,
    configure_logging,
    request_id_ctx,
    request_method_ctx,
    request_path_ctx,
)

# ── Structured JSON Logging ───────────────────────────────────────────────────

configure_logging()
logger = logging.getLogger("velyrion")

# ── Configuration ───────────────────────────────────────────────────────────────

API_KEY = os.getenv("VELYRION_API_KEY", "")  # Optional — empty means no global key
_ENV = env_config.ENV_NAME
_IS_PRODUCTION = env_config.IS_STRICT

# CORS configuration with robust production defaults
DEFAULT_ORIGINS = [
    "https://velyrion.vercel.app",
    "https://velyrion.com",
    "https://www.velyrion.com",
    "http://localhost:3000",
    "http://localhost:3001",
    "http://127.0.0.1:3000",
]
_cors_raw = os.getenv("CORS_ORIGINS", "")
if _cors_raw:
    custom_origins = [o.strip() for o in _cors_raw.split(",") if o.strip()]
    if "*" in custom_origins and not _IS_PRODUCTION:
        ALLOWED_ORIGINS = ["*"]
    else:
        ALLOWED_ORIGINS = list(set(DEFAULT_ORIGINS + [o for o in custom_origins if o != "*"]))
else:
    ALLOWED_ORIGINS = ["*"] if not _IS_PRODUCTION else DEFAULT_ORIGINS

RATE_LIMIT_RPM = int(os.getenv("RATE_LIMIT_RPM", "300"))


@asynccontextmanager
async def lifespan(app: FastAPI):
    logger.info("VELYRION starting up — initializing database")
    await init_db()
    logger.info("Database initialized — running seed")
    try:
        from seed import seed
        await seed()
        logger.info("Database seeded — system operational")
    except Exception as e:
        logger.warning(f"Seed skipped (data may already exist): {e}")
        logger.info("System operational")

    # ── Migration: fix orphaned agents with NULL owner_id ──
    try:
        from database import async_session
        from sqlalchemy import select, update, text
        from models import Agent, User
        async with async_session() as db:
            # Find agents with NULL or empty owner_id
            orphans = await db.execute(
                select(Agent).where(
                    (Agent.owner_id == None) | (Agent.owner_id == "")  # noqa: E711
                )
            )
            orphan_list = orphans.scalars().all()
            if orphan_list:
                # Assign to first admin user
                admin = await db.execute(select(User).where(User.role == "ADMIN"))
                admin_user = admin.scalars().first()
                if admin_user:
                    for agent in orphan_list:
                        agent.owner_id = admin_user.user_id
                    await db.commit()
                    logger.info(f"Migration: assigned {len(orphan_list)} orphaned agents to admin {admin_user.email}")
    except Exception as e:
        logger.warning(f"Migration check skipped: {e}")

    await ws_manager.start_pubsub()
    yield
    await ws_manager.stop_pubsub()
    logger.info("VELYRION shutting down")


app = FastAPI(
    title="VELYRION",
    description="Agent Governance & Audit Intelligence System — https://velyrion.com",
    version="3.0.0",
    lifespan=lifespan,
    docs_url=None if _IS_PRODUCTION else "/docs",
    redoc_url=None if _IS_PRODUCTION else "/redoc",
)

# ── Middleware: CORS ────────────────────────────────────────────────────────────

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "X-API-Key", "X-Request-ID", "X-CSRF-Token", "Idempotency-Key"],
)

# ── Middleware: Request ID + Logging + Pluggable Rate Limiter ──────────────────

rate_limiter = RateLimiter(default_rpm=RATE_LIMIT_RPM)


def _get_client_ip(request: Request) -> str:
    return resolve_client_ip(
        request.headers.get("x-forwarded-for", "").strip(),
        request.headers.get("x-real-ip", "").strip(),
        request.client.host if request.client else None,
    )


@app.middleware("http")
async def request_middleware(request: Request, call_next):
    # Generate request ID & bind structured logging context
    request_id = str(uuid.uuid4())[:8]
    start_time = time.time()
    client_ip = _get_client_ip(request)
    tok_req = request_id_ctx.set(request_id)
    tok_m = request_method_ctx.set(request.method)
    tok_p = request_path_ctx.set(request.url.path)
    tok_ip = client_ip_ctx.set(client_ip)

    try:
        # Rate limiting (strict per-route limits on auth endpoints; Redis-backed when REDIS_URL is set)
        allowed, _limit = await rate_limiter.allow(client_ip, request.url.path)
        if not allowed:
            logger.warning(
                f"[{request_id}] Rate limit exceeded for {client_ip} on {request.url.path}",
                extra={"event": "rate_limit_exceeded", "status": 429},
            )
            return JSONResponse(
                status_code=429,
                content={"detail": "Rate limit exceeded. Try again later."},
            )

        # Legacy global API key check (only when VELYRION_API_KEY env var is explicitly set; per-org vlr_sk_ keys are validated by api_keys router)
        if API_KEY and request.url.path.startswith("/api/"):
            auth_header = request.headers.get("x-api-key", "")
            if not auth_header.startswith("vlr_sk_") and auth_header != API_KEY:
                logger.warning(
                    f"[{request_id}] Unauthorized API access attempt from {client_ip}",
                    extra={"event": "legacy_api_key_rejected", "status": 401},
                )
                return JSONResponse(
                    status_code=401,
                    content={"detail": "Invalid or missing API key. Set x-api-key header."},
                )

        # Process request
        try:
            response: Response = await call_next(request)
        except Exception as exc:
            duration_ms = round((time.time() - start_time) * 1000)
            logger.error(
                f"[{request_id}] {request.method} {request.url.path} — ERROR in {duration_ms}ms: {exc}",
                extra={"event": "http_error", "status": 500, "duration_ms": duration_ms},
            )
            alert_notifier.schedule_error_alert(
                request_id=request_id,
                method=request.method,
                path=request.url.path,
                error=str(exc),
            )
            return JSONResponse(
                status_code=500,
                content={
                    "detail": "Internal server error",
                    "request_id": request_id,
                },
            )

        # Log completed request
        duration_ms = round((time.time() - start_time) * 1000)
        log_fn = logger.info if response.status_code < 400 else logger.warning
        log_fn(
            f"[{request_id}] {request.method} {request.url.path} → {response.status_code} ({duration_ms}ms)",
            extra={"event": "http_request", "status": response.status_code, "duration_ms": duration_ms},
        )
        if response.status_code >= 500:
            alert_notifier.schedule_error_alert(
                request_id=request_id,
                method=request.method,
                path=request.url.path,
                error=f"HTTP {response.status_code}",
            )

        # Add response headers
        response.headers["X-Request-ID"] = request_id
        response.headers["X-Response-Time"] = f"{duration_ms}ms"
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        if _IS_PRODUCTION:
            response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
        response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
        return response
    finally:
        request_id_ctx.reset(tok_req)
        request_method_ctx.reset(tok_m)
        request_path_ctx.reset(tok_p)
        client_ip_ctx.reset(tok_ip)


# ── Global Exception Handler ───────────────────────────────────────────────────

@app.exception_handler(HTTPException)
async def http_exception_handler(request: Request, exc: HTTPException):
    return JSONResponse(
        status_code=exc.status_code,
        content={
            "detail": exc.detail,
            "status_code": exc.status_code,
        },
    )


@app.exception_handler(Exception)
async def general_exception_handler(request: Request, exc: Exception):
    logger.error(f"Unhandled exception on {request.method} {request.url.path}: {exc}", exc_info=True)
    return JSONResponse(
        status_code=500,
        content={
            "detail": "Internal server error. This incident has been logged.",
            "status_code": 500,
        },
    )


# ── Mount Routers ──────────────────────────────────────────────────────────────

app.include_router(agents.router)
app.include_router(events.router)
app.include_router(violations.router)
app.include_router(anomalies.router)
app.include_router(incidents.router)
app.include_router(approvals.router)
app.include_router(alerts.router)
app.include_router(dashboard.router)
app.include_router(reports.router)
app.include_router(policies.router)
app.include_router(controls.router)
app.include_router(replay.router)
app.include_router(webhooks.router)
app.include_router(auth_router.router)
app.include_router(audit_proof.router)
app.include_router(graph.router)
app.include_router(predictions.router)

# ── Moat Feature Routers ───────────────────────────────────────────────────────
app.include_router(governance_score.router)
app.include_router(threat_intel.router)
app.include_router(behavioral_dna.router)
app.include_router(regulatory.router)
app.include_router(trust_registry.router)
app.include_router(trust_mesh.router)
app.include_router(insurance_scoring.router)
app.include_router(sandbox.router)
app.include_router(war_room.router)
app.include_router(multi_agent.router)
app.include_router(copilot.router)
app.include_router(org_router.router)
app.include_router(platform_admin.router)
app.include_router(api_keys.router)
app.include_router(mcp_gateway.router)
app.include_router(otel.router)
app.include_router(well_known.router)
app.include_router(workload_auth.router)
app.include_router(billing.router)


# ── System Endpoints ───────────────────────────────────────────────────────────

@app.api_route("/", methods=["GET", "HEAD"], tags=["system"])
async def root():
    return {
        "system": "VELYRION",
        "version": "3.0.0",
        "description": "Agent Governance & Audit Intelligence System",
        "status": "operational",
        "docs": "/docs",
    }


@app.api_route("/health", methods=["GET", "HEAD"], tags=["system"])
async def health_check():
    from datetime import datetime, timezone
    return {
        "status": "healthy",
        "version": "3.0.0",
        "environment": env_config.ENV_NAME,
        "database": "postgresql" if "postgresql" in DATABASE_URL else "sqlite",
        "uptime": "operational",
        "websocket_clients": ws_manager.client_count,
        "jwt_configured": bool(os.getenv("JWT_SECRET", "").strip()),
        "server_eval_target_ms": 15,
        "checked_at": datetime.now(timezone.utc).isoformat(),
    }


# ── WebSocket — Real-Time Event Stream ──────────────────────────────────────────

@app.websocket("/ws/events")
async def websocket_events(websocket: WebSocket):
    """Real-time org-scoped event stream — requires ?token=JWT for authentication."""
    token = websocket.query_params.get("token")
    if not token:
        await websocket.close(code=1008, reason="Authentication required. Pass ?token=JWT")
        return

    try:
        from auth import decode_token
        from database import async_session
        from models import User
        from routers.user_scope import get_user_org_id

        payload = decode_token(token)
        if payload.get("type") != "access" or not payload.get("sub"):
            await websocket.close(code=1008, reason="Invalid token type")
            return

        async with async_session() as db:
            from auth import assert_user_and_org_active
            user = await db.get(User, payload["sub"])
            if not user:
                await websocket.close(code=1008, reason="User not found")
                return
            try:
                await assert_user_and_org_active(user, db)
            except HTTPException as exc:
                await websocket.close(code=1008, reason=str(exc.detail)[:120])
                return
            org_id = await get_user_org_id(user, db)
            user_id = user.user_id
    except Exception:
        await websocket.close(code=1008, reason="Invalid or expired token")
        return

    await ws_manager.connect(websocket, user_id=user_id, org_id=org_id)
    try:
        while True:
            # Keep connection alive, listen for client messages (ping/filter)
            data = await websocket.receive_text()
            if data == "ping":
                await websocket.send_json({"type": "PONG", "clients": ws_manager.client_count})
    except WebSocketDisconnect:
        ws_manager.disconnect(websocket)
    except Exception:
        ws_manager.disconnect(websocket)
