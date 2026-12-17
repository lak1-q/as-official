"""Несколько курсов: выбор курса, независимые пути, управление курсами в админке."""
import pytest
from sqlalchemy import select

from app.models import Lesson, Section

from .conftest import choose_course, course_id, register
from .test_api import play_lesson

CHOICE = {"type": "choice", "payload": {"prompt": "Вопрос?", "options": ["да", "нет"]}, "answer": {"correct": 0}, "explanation": "Так."}


def make_course(client, admin, slug="safety", number=10, lessons=2, status="published"):
    """Курс из одного раздела с несколькими опубликованными уроками по одному заданию."""
    course = client.post(
        "/api/admin/courses", headers=admin,
        json={"slug": slug, "number": number, "title": f"Курс {slug}", "description": "Описание", "status": status},
    )
    assert course.status_code == 201, course.text
    course_id = course.json()["id"]
    section = client.post(f"/api/admin/courses/{course_id}/sections", headers=admin, json={"number": 1, "title": "Раздел"}).json()
    for number in range(1, lessons + 1):
        lesson = client.post(f"/api/admin/sections/{section['id']}/lessons", headers=admin, json={"number": number, "title": f"Урок {number}"}).json()
        client.post(f"/api/admin/lessons/{lesson['id']}/exercises", headers=admin, json=CHOICE)
        client.put(f"/api/admin/lessons/{lesson['id']}", headers=admin, json={"status": "published"})
    return course_id


def test_courses_list_and_last_opened_course(client):
    headers = register(client, course=None)
    assert client.get("/api/me", headers=headers).json()["current_course_id"] is None

    courses = client.get("/api/courses", headers=headers).json()
    assert [(c["slug"], c["lessons_total"], c["lessons_completed"], c["current"]) for c in courses] == [("asutp", 18, 0, False), ("tau", 12, 0, False), ("circuits", 9, 0, False), ("python", 20, 0, False)]

    # путь и прогресс курса открываются по id, выбирать курс заранее не нужно
    asutp = courses[0]["id"]
    course = client.get(f"/api/courses/{asutp}", headers=headers).json()
    assert course["course"]["slug"] == "asutp" and course["lessons_total"] == 18
    assert client.get(f"/api/courses/{asutp}/progress", headers=headers).json()["lessons_total"] == 18
    assert client.get("/api/courses/9999", headers=headers).status_code == 404
    assert client.get("/api/courses/9999/progress", headers=headers).status_code == 404

    # последний открытый курс запоминается и отмечается в списке
    choose_course(client, headers, "asutp")
    assert client.get("/api/me", headers=headers).json()["current_course_id"] == asutp
    assert client.get("/api/courses", headers=headers).json()[0]["current"] is True


def test_cannot_choose_missing_or_unpublished_course(client):
    admin = register(client, "admin@example.com")
    draft = make_course(client, admin, slug="draft", number=11, status="draft")
    user = register(client, course=None)
    assert client.patch("/api/me", headers=user, json={"current_course_id": draft}).status_code == 422
    assert client.patch("/api/me", headers=user, json={"current_course_id": 9999}).status_code == 422
    assert [c["slug"] for c in client.get("/api/courses", headers=user).json()] == ["asutp", "tau", "circuits", "python"]


def test_courses_have_independent_paths(client, db):
    admin = register(client, "admin@example.com")
    safety = make_course(client, admin)
    user = register(client)  # проходит АСУТП

    asutp = course_id(client, user)
    asutp_first = client.get(f"/api/courses/{asutp}", headers=user).json()["current_lesson_id"]
    attempt, _ = play_lesson(client, user, db, asutp_first)
    client.post(f"/api/attempts/{attempt}/complete", headers=user)

    # во втором курсе открыт только первый урок, прогресс в АСУТП на него не влияет
    course = client.get(f"/api/courses/{safety}", headers=user).json()
    lessons = [l for s in course["sections"] for l in s["lessons"]]
    assert course["course"]["id"] == safety
    assert [l["state"] for l in lessons] == ["available", "locked"]
    assert client.post(f"/api/lessons/{lessons[1]['id']}/start", headers=user).status_code == 403

    by_slug = {c["slug"]: c for c in client.get("/api/courses", headers=user).json()}
    assert (by_slug["asutp"]["lessons_completed"], by_slug["safety"]["lessons_completed"]) == (1, 0)

    # прогресс показывает уроки своего курса, а XP и серия общие
    progress = client.get(f"/api/courses/{safety}/progress", headers=user).json()
    assert progress["course"]["id"] == safety
    assert (progress["lessons_completed"], progress["lessons_total"]) == (0, 2)
    assert progress["total_xp"] == 15 and progress["streak"] == 1
    assert [s["title"] for s in progress["accuracy_by_section"]] == ["Раздел"]


def test_lessons_of_unpublished_course_are_closed(client, db):
    admin = register(client, "admin@example.com")
    course_id = make_course(client, admin)
    lesson = db.scalar(select(Lesson).join(Section).where(Section.course_id == course_id).order_by(Lesson.number))
    user = register(client)
    client.put(f"/api/admin/courses/{course_id}", headers=admin, json={"slug": "safety", "number": 10, "title": "Курс", "status": "draft"})
    assert client.post(f"/api/lessons/{lesson.id}/start", headers=user).status_code == 404
    assert client.get(f"/api/courses/{course_id}", headers=user).status_code == 404


def test_admin_manages_courses(client):
    admin = register(client, "admin@example.com")
    body = {"slug": "new", "number": 5, "title": "Новый курс"}
    created = client.post("/api/admin/courses", headers=admin, json=body)
    assert created.status_code == 201 and created.json()["status"] == "draft"
    assert client.post("/api/admin/courses", headers=admin, json=body).status_code == 409
    assert client.post("/api/admin/courses", headers=admin, json={**body, "slug": "Плохой код", "number": 6}).status_code == 422

    course_id = created.json()["id"]
    updated = client.put(f"/api/admin/courses/{course_id}", headers=admin, json={**body, "title": "Переименован", "status": "published"})
    assert updated.json()["title"] == "Переименован" and updated.json()["status"] == "published"

    # номер раздела уникален внутри курса, а не во всей базе
    section = client.post(f"/api/admin/courses/{course_id}/sections", headers=admin, json={"number": 1, "title": "Первый"})
    assert section.status_code == 201

    user = register(client)
    choose_course(client, user, "new")
    assert client.delete(f"/api/admin/courses/{course_id}", headers=admin).status_code == 204
    # курс удалён — выбор у пользователя сбрасывается
    assert client.get("/api/me", headers=user).json()["current_course_id"] is None
    # в админке видны и экзаменационные курсы (раздел «Экзамены»)
    assert [c["slug"] for c in client.get("/api/admin/content", headers=admin).json()["courses"]] == ["asutp", "tau", "circuits", "python", "exam-tau", "exam-networks"]


@pytest.mark.parametrize(("slug", "lesson_count"), [("tau", 12), ("circuits", 9), ("python", 20)])
def test_course_can_be_completed(client, db, slug, lesson_count):
    """Курс проходится по порядку: каждое задание принимает правильный ответ."""
    user = register(client, course=slug)
    cid = course_id(client, user, slug)
    path = client.get(f"/api/courses/{cid}", headers=user).json()
    lessons = [l for s in path["sections"] for l in s["lessons"]]
    assert len(lessons) == lesson_count
    for lesson in lessons:
        attempt, _ = play_lesson(client, user, db, lesson["id"])
        assert client.post(f"/api/attempts/{attempt}/complete", headers=user).status_code == 200
    states = [l["state"] for s in client.get(f"/api/courses/{cid}", headers=user).json()["sections"] for l in s["lessons"]]
    assert states == ["completed"] * lesson_count
