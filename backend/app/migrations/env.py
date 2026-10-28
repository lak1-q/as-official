"""Окружение Alembic. Подключение берётся из настроек приложения, а не из alembic.ini."""
from alembic import context

from app import models  # noqa: F401  (регистрирует таблицы в метаданных)
from app.db import Base, engine

config = context.config


def run_migrations_online() -> None:
    connection = config.attributes.get("connection")
    if connection is not None:
        _run(connection)
        return
    with engine.begin() as conn:
        _run(conn)


def _run(connection) -> None:
    context.configure(
        connection=connection,
        target_metadata=Base.metadata,
        render_as_batch=True,  # SQLite не умеет ALTER TABLE: изменения идут через пересоздание таблицы
    )
    with context.begin_transaction():
        context.run_migrations()


run_migrations_online()
