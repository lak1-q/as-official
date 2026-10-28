"""Несколько курсов: таблица courses, разделы привязаны к курсу, у пользователя — текущий курс.

Существующие разделы переезжают в курс «Основы АСУТП» (slug asutp — тот же, что в backend/content/asutp),
и этот курс становится текущим у всех, кто уже зарегистрирован.

Revision ID: 0002
Revises: 0001
"""
import sqlalchemy as sa
from alembic import op

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None

# Безымянные ограничения из старых баз SQLite получают при отражении те же имена, что дал бы PostgreSQL.
NAMING = {"uq": "%(table_name)s_%(column_0_name)s_key", "fk": "%(table_name)s_%(column_0_name)s_fkey"}

DEFAULT_COURSE = {
    "slug": "asutp",
    "number": 1,
    "title": "Основы АСУТП",
    "description": "От датчиков и исполнительных устройств до ПЛК, SCADA и регулирования.",
    "status": "published",
}


def upgrade() -> None:
    courses = op.create_table(
        "courses",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("slug", sa.String(64), nullable=False),
        sa.Column("number", sa.Integer(), nullable=False),
        sa.Column("title", sa.String(200), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("status", sa.String(20), nullable=False),
        sa.UniqueConstraint("slug", name="courses_slug_key"),
        sa.UniqueConstraint("number", name="courses_number_key"),
    )

    conn = op.get_bind()
    course_id = None
    if conn.scalar(sa.text("SELECT COUNT(*) FROM sections")):
        conn.execute(courses.insert().values(**DEFAULT_COURSE))
        course_id = conn.scalar(sa.select(courses.c.id).where(courses.c.slug == DEFAULT_COURSE["slug"]))

    with op.batch_alter_table("sections") as batch:
        batch.add_column(sa.Column("course_id", sa.Integer(), nullable=True))
    if course_id is not None:
        conn.execute(sa.text("UPDATE sections SET course_id = :id"), {"id": course_id})
    with op.batch_alter_table("sections", naming_convention=NAMING) as batch:
        batch.alter_column("course_id", existing_type=sa.Integer(), nullable=False)
        batch.create_foreign_key("sections_course_id_fkey", "courses", ["course_id"], ["id"], ondelete="CASCADE")
        batch.drop_constraint("sections_number_key", type_="unique")
        batch.create_unique_constraint("sections_course_id_number_key", ["course_id", "number"])
        batch.create_index("ix_sections_course_id", ["course_id"])

    with op.batch_alter_table("users", naming_convention=NAMING) as batch:
        batch.add_column(sa.Column("current_course_id", sa.Integer(), nullable=True))
        batch.create_foreign_key("users_current_course_id_fkey", "courses", ["current_course_id"], ["id"], ondelete="SET NULL")
    if course_id is not None:
        conn.execute(sa.text("UPDATE users SET current_course_id = :id"), {"id": course_id})


def downgrade() -> None:
    with op.batch_alter_table("users", naming_convention=NAMING) as batch:
        batch.drop_constraint("users_current_course_id_fkey", type_="foreignkey")
        batch.drop_column("current_course_id")
    with op.batch_alter_table("sections", naming_convention=NAMING) as batch:
        batch.drop_index("ix_sections_course_id")
        batch.drop_constraint("sections_course_id_number_key", type_="unique")
        batch.drop_constraint("sections_course_id_fkey", type_="foreignkey")
        batch.drop_column("course_id")
        batch.create_unique_constraint("sections_number_key", ["number"])
    op.drop_table("courses")
