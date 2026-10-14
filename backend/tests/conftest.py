import os
import tempfile
from pathlib import Path

# Настройки должны быть заданы до импорта приложения.
_tmp = tempfile.mkdtemp(prefix="asutp-tests-")
os.environ["DATABASE_URL"] = f"sqlite:///{Path(_tmp, 'test.db').as_posix()}"
os.environ["REMINDERS_ENABLED"] = "false"
os.environ["ADMIN_EMAIL"] = "admin@example.com"
os.environ["SECRET_KEY"] = "test-secret-test-secret-test-secret-1234"

import json  # noqa: E402

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.cli import CONTENT_DIR  # noqa: E402
from app.db import Base, SessionLocal, engine  # noqa: E402
from app.importer import import_content  # noqa: E402
from app.main import app  # noqa: E402


@pytest.fixture()
def db():
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    with SessionLocal() as session:
        yield session


@pytest.fixture()
def seeded(db):
    sections = [json.loads(p.read_text(encoding="utf-8")) for p in sorted(CONTENT_DIR.glob("*.json"))]
    import_content(db, sections)
    return db


@pytest.fixture()
def client(seeded):
    with TestClient(app) as c:
        yield c


def register(client, email="user@example.com", password="password123", **extra):
    r = client.post("/api/auth/register", json={"email": email, "password": password, **extra})
    assert r.status_code == 201, r.text
    return {"Authorization": f"Bearer {r.json()['token']}"}
