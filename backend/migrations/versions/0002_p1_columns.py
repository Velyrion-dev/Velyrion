"""P1 security columns: MFA/TOTP on users, idempotency_key on audit_logs, scopes & expires_at on api_keys.

Revision ID: 0002_p1_columns
Revises: 0001_baseline_schema
Create Date: 2026-12-31
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

revision = "0002_p1_columns"
down_revision = "0001_baseline_schema"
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
        ("users", sa.Column("mfa_enabled", sa.Boolean(), server_default=sa.text("false"), nullable=True)),
        ("users", sa.Column("mfa_secret_encrypted", sa.String(512), nullable=True)),
        ("users", sa.Column("mfa_backup_codes", sa.JSON(), nullable=True)),
        ("audit_logs", sa.Column("idempotency_key", sa.String(128), nullable=True)),
        ("api_keys", sa.Column("scopes", sa.JSON(), nullable=True)),
        ("api_keys", sa.Column("expires_at", sa.DateTime(), nullable=True)),
    ]
    for table, col in additions:
        if not _has_column(bind, table, col.name):
            op.add_column(table, col)


def downgrade() -> None:
    bind = op.get_bind()
    drops = [
        ("api_keys", "expires_at"),
        ("api_keys", "scopes"),
        ("audit_logs", "idempotency_key"),
        ("users", "mfa_backup_codes"),
        ("users", "mfa_secret_encrypted"),
        ("users", "mfa_enabled"),
    ]
    for table, col_name in drops:
        if _has_column(bind, table, col_name):
            op.drop_column(table, col_name)
