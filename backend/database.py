"""Database configuration — async SQLAlchemy with SQLite (dev) or Neon/PostgreSQL (prod)."""

import os
import env_config  # noqa: F401 — loads .env before reading DATABASE_URL
from urllib.parse import urlparse, parse_qsl, urlencode, urlunparse
from sqlalchemy import inspect, text
from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker, AsyncSession
from sqlalchemy.orm import DeclarativeBase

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

_engine_kwargs: dict = {
    "echo": False,
    "pool_pre_ping": True,
}
if "postgresql+asyncpg://" in DATABASE_URL:
    # Neon serverless closes idle connections after ~5 minutes; recycle proactively at 4 minutes
    _engine_kwargs.update({
        "pool_recycle": 240,
        "pool_size": 5,
        "max_overflow": 10,
    })

engine = create_async_engine(DATABASE_URL, **_engine_kwargs)
async_session = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)


class Base(DeclarativeBase):
    pass


async def get_db():
    async with async_session() as session:
        yield session


_COLUMN_MIGRATIONS = [
    ("users", "preferences", "JSON"),
    ("threat_patterns", "org_id", "VARCHAR(64)"),
    ("regulatory_assessments", "org_id", "VARCHAR(64)"),
    ("trust_agreements", "org_id", "VARCHAR(64)"),
    ("cross_org_events", "org_id", "VARCHAR(64)"),
    ("simulation_runs", "org_id", "VARCHAR(64)"),
    ("simulation_runs", "user_id", "VARCHAR(64)"),
    ("inter_agent_policies", "org_id", "VARCHAR(64)"),
]


def _apply_column_migrations(sync_conn) -> None:
    """Idempotently add new nullable columns to existing SQLite/PostgreSQL tables."""
    inspector = inspect(sync_conn)
    existing_tables = set(inspector.get_table_names())
    for table_name, col_name, col_type in _COLUMN_MIGRATIONS:
        if table_name not in existing_tables:
            continue
        existing_cols = {c["name"] for c in inspector.get_columns(table_name)}
        if col_name not in existing_cols:
            sync_conn.execute(text(f"ALTER TABLE {table_name} ADD COLUMN {col_name} {col_type}"))


async def init_db():
    async with engine.begin() as conn:
        from models import Base  # noqa: F401
        await conn.run_sync(Base.metadata.create_all)
        await conn.run_sync(_apply_column_migrations)
