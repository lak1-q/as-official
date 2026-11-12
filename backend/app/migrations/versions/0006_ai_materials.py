"""Личная история ИИ-помощника.

Revision ID: 0006
Revises: 0005
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0006"
down_revision = "0005"
branch_labels = None
depends_on = None

JSON = sa.JSON().with_variant(postgresql.JSONB(), "postgresql")


def upgrade() -> None:
    # Existing Gdev installations already have this table and personal history.
    if sa.inspect(op.get_bind()).has_table("ai_materials"):
        return
    op.create_table(
        "ai_materials",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("topic", sa.String(1000), nullable=False),
        sa.Column("title", sa.String(200), nullable=False),
        sa.Column("content", JSON, nullable=False),
        sa.Column("sources", JSON, nullable=False),
        sa.Column("quiz_answers", JSON, nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_ai_materials_user_id", "ai_materials", ["user_id"])


def downgrade() -> None:
    op.drop_index("ix_ai_materials_user_id", table_name="ai_materials")
    op.drop_table("ai_materials")
