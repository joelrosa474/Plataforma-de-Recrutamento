"""add admin governance and audit logs

Revision ID: a1c9e4f8b2d0
Revises: f2b8d4e7a3c1
"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa

revision: str = "a1c9e4f8b2d0"
down_revision: Union[str, None] = "f2b8d4e7a3c1"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    user_cols = {column["name"] for column in inspector.get_columns("usuarios")}

    if "ativo" not in user_cols:
        op.add_column("usuarios", sa.Column("ativo", sa.Integer(), nullable=False, server_default="1"))
    if "empresa_verificada" not in user_cols:
        op.add_column("usuarios", sa.Column("empresa_verificada", sa.Integer(), nullable=False, server_default="1"))
    if "motivo_suspensao" not in user_cols:
        op.add_column("usuarios", sa.Column("motivo_suspensao", sa.Text(), nullable=True))

    tables = set(inspector.get_table_names())
    if "audit_logs" not in tables:
        op.create_table(
            "audit_logs",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("admin_id", sa.Integer(), nullable=True),
            sa.Column("admin_email", sa.String(), nullable=False),
            sa.Column("acao", sa.String(), nullable=False),
            sa.Column("alvo_tipo", sa.String(), nullable=False),
            sa.Column("alvo_id", sa.Integer(), nullable=True),
            sa.Column("alvo_nome", sa.String(), nullable=True),
            sa.Column("motivo", sa.Text(), nullable=True),
            sa.Column("detalhes_json", sa.Text(), nullable=True),
            sa.Column("data_criacao", sa.DateTime(), nullable=False),
        )
        op.create_index("ix_audit_logs_admin_id", "audit_logs", ["admin_id"])
        op.create_index("ix_audit_logs_acao", "audit_logs", ["acao"])


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    tables = set(inspector.get_table_names())

    if "audit_logs" in tables:
        op.drop_index("ix_audit_logs_acao", table_name="audit_logs")
        op.drop_index("ix_audit_logs_admin_id", table_name="audit_logs")
        op.drop_table("audit_logs")

    user_cols = {column["name"] for column in inspector.get_columns("usuarios")}
    if "motivo_suspensao" in user_cols:
        op.drop_column("usuarios", "motivo_suspensao")
    if "empresa_verificada" in user_cols:
        op.drop_column("usuarios", "empresa_verificada")
    if "ativo" in user_cols:
        op.drop_column("usuarios", "ativo")
