"""Database configuration — async SQLAlchemy with SQLite (dev) or Neon/PostgreSQL (prod)."""

import os
import time
import env_config  # noqa: F401 — loads .env before reading DATABASE_URL
from urllib.parse import urlparse, parse_qsl, urlencode, urlunparse
from sqlalchemy import inspect, text, event
from sqlalchemy.exc import DisconnectionError
from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker, AsyncSession
from sqlalchemy.orm import DeclarativeBase
from sqlalchemy.pool import NullPool

DATABASE_URL = os.getenv("DATABASE_URL", "sqlite+aiosqlite:///./velyrion.db")

# Neon, Supabase & Railway provide postgres:// or postgresql://; SQLAlchemy async requires postgresql+asyncpg://
if DATABASE_URL.startswith("postgres://"):
    DATABASE_URL = DATABASE_URL.replace("postgres://", "postgresql+asyncpg://", 1)
elif DATABASE_URL.startswith("postgresql://") and not DATABASE_URL.startswith("postgresql+asyncpg://"):
    DATABASE_URL = DATABASE_URL.replace("postgresql://", "postgresql+asyncpg://", 1)

# Normalize query params for asyncpg (strip channel_binding, convert sslmode -> ssl)
if "postgresql+asyncpg://" in DATABASE_URL:
    parsed = urlparse(DATABASE_URL)
    params = []
    for k, v in parse_qsl(parsed.query, keep_blank_values=True):
        if k == "channel_binding":
            continue
        if k == "sslmode":
            params.append(("ssl", v))
        else:
            params.append((k, v))
    DATABASE_URL = urlunparse(parsed._replace(query=urlencode(params)))

_is_postgres = "postgresql+asyncpg://" in DATABASE_URL
_engine_kwargs: dict = {
    "echo": False,
    "pool_pre_ping": not _is_postgres,
}
if _is_postgres:
    # Neon serverless closes idle connections after ~5 minutes; recycle proactively at 3 minutes.
    # Disable asyncpg's prepared statement cache so Neon's PgBouncer transaction pooler never hangs/errors.
    # Instead of running `SELECT 1` on EVERY checkout (costing ~800ms per warm request over WAN),
    # we attach an idle-only ping below when a connection has been idle > 30s.
    if os.getenv("DB_NULL_POOL", "").lower() in ("1", "true"):
        _engine_kwargs.update({
            "poolclass": NullPool,
            "pool_pre_ping": False,
            "connect_args": {
                "statement_cache_size": 0,
                "prepared_statement_cache_size": 0,
            },
        })
    else:
        _engine_kwargs.update({
            "pool_recycle": 180,
            "pool_size": 5,
            "max_overflow": 10,
            "connect_args": {
                "statement_cache_size": 0,
                "prepared_statement_cache_size": 0,
            },
        })

engine = create_async_engine(DATABASE_URL, **_engine_kwargs)

if _is_postgres:
    _IDLE_PING_SECONDS = 30.0

    @event.listens_for(engine.sync_engine, "checkin")
    def _record_conn_checkin(dbapi_conn, connection_record):
        connection_record.info["last_used"] = time.monotonic()

    @event.listens_for(engine.sync_engine, "checkout")
    def _ping_if_idle(dbapi_conn, connection_record, connection_proxy):
        last_used = connection_record.info.get("last_used")
        if last_used is not None and (time.monotonic() - last_used) > _IDLE_PING_SECONDS:
            try:
                cur = dbapi_conn.cursor()
                cur.execute("SELECT 1")
                cur.close()
            except Exception as exc:
                raise DisconnectionError(f"Idle Postgres connection lost: {exc}") from exc
async_session = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)


class Base(DeclarativeBase):
    pass


async def get_db():
    async with async_session() as session:
        yield session


_COLUMN_MIGRATIONS = [
    ("users", "preferences", "JSON"),
    ("users", "is_suspended", "BOOLEAN DEFAULT FALSE"),
    ("users", "suspended_at", "TIMESTAMP"),
    ("users", "suspended_reason", "VARCHAR(255) DEFAULT ''"),
    ("users", "mfa_enabled", "BOOLEAN DEFAULT FALSE"),
    ("users", "mfa_secret_encrypted", "VARCHAR(512)"),
    ("users", "mfa_backup_codes", "JSON"),
    ("organizations", "is_suspended", "BOOLEAN DEFAULT FALSE"),
    ("organizations", "suspended_at", "TIMESTAMP"),
    ("organizations", "suspended_reason", "VARCHAR(255) DEFAULT ''"),
    ("organizations", "deleted_at", "TIMESTAMP"),
    ("organizations", "deleted_by", "VARCHAR(64)"),
    ("organizations", "stripe_customer_id", "VARCHAR(128)"),
    ("organizations", "stripe_subscription_id", "VARCHAR(128)"),
    ("organizations", "billing_status", "VARCHAR(32) DEFAULT 'none'"),
    ("audit_logs", "idempotency_key", "VARCHAR(128)"),
    ("api_keys", "scopes", "JSON"),
    ("api_keys", "expires_at", "TIMESTAMP"),
    ("threat_patterns", "org_id", "VARCHAR(64)"),
    ("regulatory_assessments", "org_id", "VARCHAR(64)"),
    ("trust_agreements", "org_id", "VARCHAR(64)"),
    ("cross_org_events", "org_id", "VARCHAR(64)"),
    ("simulation_runs", "org_id", "VARCHAR(64)"),
    ("simulation_runs", "user_id", "VARCHAR(64)"),
    ("inter_agent_policies", "org_id", "VARCHAR(64)"),
]


def _sync_postgres_schema_and_migrations(sync_conn, metadata) -> None:
    """Fast 1-query PostgreSQL table check + idempotent column migrations."""
    rows = sync_conn.execute(
        text(
            "SELECT table_name, column_name "
            "FROM information_schema.columns "
            "WHERE table_schema = current_schema()"
        )
    ).fetchall()
    table_cols: dict[str, set[str]] = {}
    for tname, cname in rows:
        table_cols.setdefault(tname, set()).add(cname)

    expected_tables = set(metadata.tables.keys())
    if not expected_tables.issubset(table_cols.keys()):
        metadata.create_all(sync_conn)
        rows = sync_conn.execute(
            text(
                "SELECT table_name, column_name "
                "FROM information_schema.columns "
                "WHERE table_schema = current_schema()"
            )
        ).fetchall()
        table_cols = {}
        for tname, cname in rows:
            table_cols.setdefault(tname, set()).add(cname)

    for table_name, col_name, col_type in _COLUMN_MIGRATIONS:
        cols = table_cols.get(table_name)
        if cols is not None and col_name not in cols:
            sync_conn.execute(
                text(f"ALTER TABLE {table_name} ADD COLUMN IF NOT EXISTS {col_name} {col_type}")
            )
            cols.add(col_name)


def _apply_column_migrations(sync_conn) -> None:
    """Idempotently add new nullable columns to existing SQLite/PostgreSQL tables."""
    if sync_conn.dialect.name == "postgresql":
        from models import Base
        _sync_postgres_schema_and_migrations(sync_conn, Base.metadata)
        return

    inspector = inspect(sync_conn)
    existing_tables = set(inspector.get_table_names())
    cols_cache: dict[str, set[str]] = {}
    for table_name, col_name, col_type in _COLUMN_MIGRATIONS:
        if table_name not in existing_tables:
            continue
        if table_name not in cols_cache:
            cols_cache[table_name] = {c["name"] for c in inspector.get_columns(table_name)}
        if col_name not in cols_cache[table_name]:
            sync_conn.execute(text(f"ALTER TABLE {table_name} ADD COLUMN {col_name} {col_type}"))
            cols_cache[table_name].add(col_name)


async def init_db():
    async with engine.begin() as conn:
        from models import Base  # noqa: F401
        if conn.dialect.name == "postgresql":
            await conn.run_sync(_sync_postgres_schema_and_migrations, Base.metadata)
        else:
            await conn.run_sync(Base.metadata.create_all)
            await conn.run_sync(_apply_column_migrations)
