import os
import tempfile
from pathlib import Path

# Настройки должны быть заданы до импорта приложения.
_tmp = tempfile.mkdtemp(prefix="asutp-tests-")
os.environ["DATABASE_URL"] = f"sqlite:///{Path(_tmp, 'test.db').as_posix()}"
os.environ["REMINDERS_ENABLED"] = "false"
os.environ["NEWS_ENABLED"] = "false"
os.environ["ADMIN_EMAIL"] = "admin@example.com"
os.environ["SECRET_KEY"] = "test-secret-test-secret-test-secret-1234"

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.cli import CONTENT_DIR  # noqa: E402
from app.db import Base, SessionLocal, engine  # noqa: E402
from app.importer import import_content, read_content_dir  # noqa: E402
from app.main import app  # noqa: E402


@pytest.fixture()
def db():
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    with SessionLocal() as session:
        yield session


@pytest.fixture()
def seeded(db):
    import_content(db, read_content_dir(CONTENT_DIR))
    return db


@pytest.fixture()
def client(seeded):
    with TestClient(app) as c:
        yield c


def register(client, email="user@example.com", password="password123", course="asutp", **extra):
    """Регистрирует пользователя и (если course не None) выбирает ему курс по slug."""
    r = client.post("/api/auth/register", json={"email": email, "password": password, **extra})
    assert r.status_code == 201, r.text
    headers = {"Authorization": f"Bearer {r.json()['token']}"}
    if course is not None:
        choose_course(client, headers, course)
    return headers


def course_id(client, headers, slug="asutp"):
    return next(c["id"] for c in client.get("/api/courses", headers=headers).json() if c["slug"] == slug)


def choose_course(client, headers, slug):
    course_id_ = course_id(client, headers, slug)
    r = client.patch("/api/me", headers=headers, json={"current_course_id": course_id_})
    assert r.status_code == 200, r.text
    return course_id_
