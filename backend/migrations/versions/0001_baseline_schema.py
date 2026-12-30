"""Baseline Velyrion schema (idempotent create_all for fresh DBs).

Revision ID: 0001_baseline_schema
Revises:
Create Date: 2026-12-31
"""

from alembic import op
from models import Base

revision = "0001_baseline_schema"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    Base.metadata.create_all(bind=bind)


def downgrade() -> None:
    bind = op.get_bind()
    Base.metadata.drop_all(bind=bind)
