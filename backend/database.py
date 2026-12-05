"""Database configuration — async SQLAlchemy with SQLite (dev) or PostgreSQL (prod)."""

import os
from sqlalchemy import inspect, text
from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker, AsyncSession
from sqlalchemy.orm import DeclarativeBase

DATABASE_URL = os.getenv("DATABASE_URL", "sqlite+aiosqlite:///./velyrion.db")

# Neon, Supabase & Railway provide postgres:// or postgresql:// but SQLAlchemy needs postgresql+asyncpg://
if DATABASE_URL.startswith("postgres://"):
    DATABASE_URL = DATABASE_URL.replace("postgres://", "postgresql+asyncpg://", 1)
elif DATABASE_URL.startswith("postgresql://") and not DATABASE_URL.startswith("postgresql+asyncpg://"):
    DATABASE_URL = DATABASE_URL.replace("postgresql://", "postgresql+asyncpg://", 1)

# Neon connection strings include ?sslmode=require, which asyncpg rejects in favor of ?ssl=require
if "postgresql+asyncpg://" in DATABASE_URL:
    DATABASE_URL = DATABASE_URL.replace("sslmode=require", "ssl=require")
    DATABASE_URL = DATABASE_URL.replace("sslmode=verify-ca", "ssl=verify-ca")
    DATABASE_URL = DATABASE_URL.replace("sslmode=verify-full", "ssl=verify-full")

engine = create_async_engine(DATABASE_URL, echo=False)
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
