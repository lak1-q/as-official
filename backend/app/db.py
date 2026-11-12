from collections.abc import Iterator
from pathlib import Path

from sqlalchemy import create_engine, inspect, text
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from .config import settings

_connect_args = {"check_same_thread": False} if settings.database_url.startswith("sqlite") else {}
engine = create_engine(settings.database_url, connect_args=_connect_args, pool_pre_ping=True)
SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


class Base(DeclarativeBase):
    pass


def get_db() -> Iterator[Session]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


MIGRATIONS_DIR = Path(__file__).resolve().parent / "migrations"


def alembic_config(connection=None):
    from alembic.config import Config

    config = Config()
    config.set_main_option("script_location", str(MIGRATIONS_DIR))
    config.attributes["connection"] = connection
    return config


def init_db() -> None:
    """Приводит схему базы к последней версии миграций.

    Базы, созданные через create_all, помечаются последней полностью представленной
    в них ревизией. Новые таблицы всегда добавляются миграциями.
    """
    from alembic import command

    with engine.begin() as conn:
        tables = set(inspect(conn).get_table_names())
        config = alembic_config(conn)
        # Gdev originally used revision 0004 for ai_materials, while dev used
        # the same revision for news_posts. Resume the shared chain at 0003;
        # migration 0006 preserves the AI table already created by Gdev.
        if "alembic_version" in tables and "ai_materials" in tables and "news_posts" not in tables:
            versions = conn.execute(text("SELECT version_num FROM alembic_version")).scalars().all()
            if versions == ["0004"]:
                command.stamp(config, "0003")
        if "alembic_version" not in tables and "users" in tables:
            if "courses" not in tables:
                revision = "0001"
            elif "exam_attempts" not in tables:
                revision = "0002"
            elif "news_posts" not in tables:
                revision = "0003"
            elif "channel" not in {c["name"] for c in inspect(conn).get_columns("news_posts")}:
                revision = "0004"
            elif "ai_materials" not in tables:
                revision = "0005"
            else:
                revision = "0006"
            command.stamp(config, revision)
        command.upgrade(config, "head")
