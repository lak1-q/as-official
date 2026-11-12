"""Миграции: база без курсов (как до их появления) переходит на новую схему без потери данных."""
import tempfile
from pathlib import Path

from alembic import command
from sqlalchemy import create_engine, inspect, text

from app.db import alembic_config


def _engine():
    path = Path(tempfile.mkdtemp(prefix="asutp-migrate-"), "old.db")
    return create_engine(f"sqlite:///{path.as_posix()}")


def test_old_database_moves_into_default_course():
    engine = _engine()
    with engine.begin() as conn:
        command.upgrade(alembic_config(conn), "0001")
        conn.execute(text(
            "INSERT INTO users (id, email, password_hash, created_at, daily_goal_minutes, reminder_enabled, reminder_time, timezone, is_admin) "
            "VALUES (1, 'old@example.com', 'x', '2026-10-01 10:00:00', 10, 0, '19:00', 'UTC', 0)"
        ))
        conn.execute(text("INSERT INTO sections (id, number, title) VALUES (1, 1, 'Раздел'), (2, 2, 'Второй')"))
        conn.execute(text("INSERT INTO lessons (id, section_id, number, title, status, version) VALUES (1, 1, 1, 'Урок', 'published', 1)"))

    with engine.begin() as conn:
        command.upgrade(alembic_config(conn), "head")

    with engine.connect() as conn:
        course = conn.execute(text("SELECT id, slug, status FROM courses")).one()
        assert course.slug == "asutp" and course.status == "published"
        assert conn.execute(text("SELECT DISTINCT course_id FROM sections")).scalars().all() == [course.id]
        assert conn.execute(text("SELECT current_course_id FROM users")).scalar() == course.id
        assert conn.execute(text("SELECT title FROM lessons")).scalar() == "Урок"
        # номер раздела теперь уникален внутри курса
        uniques = {tuple(u["column_names"]) for u in inspect(conn).get_unique_constraints("sections")}
        assert ("course_id", "number") in uniques and ("number",) not in uniques


def test_empty_database_gets_no_default_course():
    engine = _engine()
    with engine.begin() as conn:
        command.upgrade(alembic_config(conn), "head")
    with engine.connect() as conn:
        assert conn.execute(text("SELECT COUNT(*) FROM courses")).scalar() == 0
        assert "current_course_id" in {c["name"] for c in inspect(conn).get_columns("users")}
        assert "channel" in {c["name"] for c in inspect(conn).get_columns("news_posts")}
        assert "ai_materials" in inspect(conn).get_table_names()


def test_news_database_gets_ai_history_without_losing_posts():
    engine = _engine()
    with engine.begin() as conn:
        command.upgrade(alembic_config(conn), "0005")
        conn.execute(text(
            "INSERT INTO news_posts (id, channel, source_id, source_url, text, status) "
            "VALUES (1, 'sandbox_ru', 123, 'https://t.me/sandbox_ru/123', 'News', 'published')"
        ))
        command.upgrade(alembic_config(conn), "head")
        assert "ai_materials" in inspect(conn).get_table_names()
        assert conn.execute(text("SELECT text, status FROM news_posts WHERE id = 1")).one() == ("News", "published")
        command.downgrade(alembic_config(conn), "0005")
        assert "ai_materials" not in inspect(conn).get_table_names()
        assert conn.execute(text("SELECT COUNT(*) FROM news_posts")).scalar() == 1


def test_downgrade_restores_old_schema():
    engine = _engine()
    with engine.begin() as conn:
        command.upgrade(alembic_config(conn), "head")
        command.downgrade(alembic_config(conn), "0001")
    with engine.connect() as conn:
        assert "courses" not in inspect(conn).get_table_names()
        assert "course_id" not in {c["name"] for c in inspect(conn).get_columns("sections")}
