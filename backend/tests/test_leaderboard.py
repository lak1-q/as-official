"""Таблица лидеров на главной."""
from datetime import date

from sqlalchemy import select

from app.models import DailyActivity, User
from app.routers.progress import LEADERBOARD_SIZE

from .conftest import register


def give_xp(db, email: str, xp: int, day: date = date(2026, 10, 1)) -> None:
    user = db.scalar(select(User).where(User.email == email))
    db.add(DailyActivity(user_id=user.id, day=day, xp=xp, minutes=1.0))
    db.commit()


def test_order_ties_and_masked_names(client, db):
    me = register(client, "me.user@example.com", course=None)
    for email in ("anna@example.com", "boris@example.com", "vera@example.com"):
        register(client, email, course=None)
    give_xp(db, "anna@example.com", 100)
    give_xp(db, "boris@example.com", 40)
    give_xp(db, "boris@example.com", 20, date(2026, 10, 2))  # очки за разные дни складываются
    give_xp(db, "me.user@example.com", 60)

    board = client.get("/api/leaderboard", headers=me).json()
    assert [(r["place"], r["name"], r["xp"], r["me"]) for r in board["top"]] == [
        (1, "an***", 100, False),
        (2, "me***", 60, True),  # при равенстве очков место общее, выше — кто раньше зарегистрировался
        (2, "bo***", 60, False),
    ]
    assert board["me"] == {"place": 2, "name": "me***", "xp": 60, "me": True}
    assert board["total"] == 4
    # адреса целиком в ответ не попадают
    assert "example.com" not in str(board)


def test_my_place_outside_top_and_without_points(client, db):
    me = register(client, "zero@example.com", course=None)
    for i in range(LEADERBOARD_SIZE + 2):
        register(client, f"user{i}@example.com", course=None)
        give_xp(db, f"user{i}@example.com", 100 - i)

    board = client.get("/api/leaderboard", headers=me).json()
    assert len(board["top"]) == LEADERBOARD_SIZE
    assert all(not r["me"] for r in board["top"])
    # без очков — последнее место, но своё место видно
    assert board["me"]["xp"] == 0 and board["me"]["place"] == LEADERBOARD_SIZE + 3


def test_requires_login(client):
    assert client.get("/api/leaderboard").status_code == 401
