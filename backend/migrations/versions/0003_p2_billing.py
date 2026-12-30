"""P2 billing columns on organizations: stripe_customer_id, stripe_subscription_id, billing_status.

Revision ID: 0003_p2_billing
Revises: 0002_p1_columns
Create Date: 2026-12-31
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

revision = "0003_p2_billing"
down_revision = "0002_p1_columns"
branch_labels = None
depends_on = None


def _has_column(bind, table: str, column: str) -> bool:
    insp = inspect(bind)
    if table not in insp.get_table_names():
        return False
    return any(c["name"] == column for c in insp.get_columns(table))


def upgrade() -> None:
    bind = op.get_bind()
    additions = [
        ("organizations", sa.Column("stripe_customer_id", sa.String(128), nullable=True)),
        ("organizations", sa.Column("stripe_subscription_id", sa.String(128), nullable=True)),
        ("organizations", sa.Column("billing_status", sa.String(32), server_default="none", nullable=True)),
    ]
    for table, col in additions:
        if not _has_column(bind, table, col.name):
            op.add_column(table, col)


def downgrade() -> None:
    bind = op.get_bind()
    for table, col_name in [
        ("organizations", "billing_status"),
        ("organizations", "stripe_subscription_id"),
        ("organizations", "stripe_customer_id"),
    ]:
        if _has_column(bind, table, col_name):
            op.drop_column(table, col_name)
