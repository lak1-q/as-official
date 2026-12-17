from datetime import timedelta

from sqlalchemy import func, select

from app.models import DailyActivity, Exercise, ExerciseResult, Lesson, User
from app.services import streak_from_days, user_today

from .conftest import course_id, register


def solution(exercise: Exercise) -> dict:
    """Правильный ответ в том виде, в котором его отправляет клиент."""
    p, a = exercise.payload, exercise.answer
    return {
        "choice": lambda: {"choice": p["options"][a["correct"]]},
        "matching": lambda: {"pairs": a["pairs"]},
        "ordering": lambda: {"order": a["order"]},
        "build_scheme": lambda: {"slots": a["slots"]},
        "find_error": lambda: {"target": a["target"]},
        "code": lambda: {"code": a["solution"]},
        "predict": lambda: {"output": a["output"]},
        "fill": lambda: {"blanks": [variants[0] for variants in a["blanks"]]},
    }[exercise.type]()


def play_lesson(client, headers, db, lesson_id, mistakes=0):
    started = client.post(f"/api/lessons/{lesson_id}/start", headers=headers)
    assert started.status_code == 200, started.text
    data = started.json()
    attempt = data["attempt_id"]
    exercises = {e.id: e for e in db.scalars(select(Exercise).where(Exercise.lesson_id == lesson_id))}
    ids = [e["id"] for e in data["lesson"]["exercises"]]
    last = None
    for index, ex_id in enumerate(ids):
        if index < mistakes:
            r = client.post(f"/api/attempts/{attempt}/answer", headers=headers, json={"exercise_id": ex_id, "answer": {"x": 1}})
            assert r.json()["correct"] is False
        r = client.post(
            f"/api/attempts/{attempt}/answer", headers=headers,
            json={"exercise_id": ex_id, "answer": solution(exercises[ex_id])},
        )
        last = r.json()
        assert last["correct"] is True, last
    return attempt, last


def test_auth_flow(client):
    headers = register(client)
    assert client.get("/api/me", headers=headers).json()["email"] == "user@example.com"

    dup = client.post("/api/auth/register", json={"email": "USER@example.com", "password": "password123"})
    assert dup.status_code == 409

    assert client.post("/api/auth/login", json={"email": "user@example.com", "password": "bad-password"}).status_code == 401
    ok = client.post("/api/auth/login", json={"email": "User@Example.com", "password": "password123"})
    assert ok.status_code == 200 and ok.json()["token"]

    assert client.get("/api/courses/1").status_code == 401
    assert client.post("/api/auth/register", json={"email": "x@example.com", "password": "short"}).status_code == 422
    assert client.post("/api/auth/register", json={"email": "y@example.com", "password": "password123", "daily_goal_minutes": 7}).status_code == 422


def test_settings(client):
    headers = register(client)
    r = client.patch("/api/me", headers=headers, json={"daily_goal_minutes": 15, "reminder_enabled": True, "reminder_time": "08:30", "timezone": "Europe/Moscow"})
    assert r.status_code == 200
    body = r.json()
    assert (body["daily_goal_minutes"], body["reminder_time"], body["timezone"]) == (15, "08:30", "Europe/Moscow")
    assert client.patch("/api/me", headers=headers, json={"reminder_time": "25:99"}).status_code == 422
    assert client.patch("/api/me", headers=headers, json={"daily_goal_minutes": 3}).status_code == 422
    # неизвестный часовой пояс не ломает приложение
    assert client.patch("/api/me", headers=headers, json={"timezone": "Mars/Base"}).json()["timezone"] == "UTC"


def test_course_unlocks_sequentially(client, db):
    headers = register(client)
    course = client.get(f"/api/courses/{course_id(client, headers)}", headers=headers).json()
    lessons = [l for s in course["sections"] for l in s["lessons"]]
    assert len(lessons) == 18
    assert [l["state"] for l in lessons] == ["available"] + ["locked"] * 17
    assert course["current_lesson_id"] == lessons[0]["id"]

    assert client.post(f"/api/lessons/{lessons[1]['id']}/start", headers=headers).status_code == 403

    attempt, _ = play_lesson(client, headers, db, lessons[0]["id"])
    done = client.post(f"/api/attempts/{attempt}/complete", headers=headers).json()
    assert done["xp"] == 15 and done["perfect"] is True and done["streak"] == 1

    course = client.get(f"/api/courses/{course_id(client, headers)}", headers=headers).json()
    states = [l["state"] for s in course["sections"] for l in s["lessons"]]
    assert states[:3] == ["completed", "available", "locked"]
    assert course["lessons_completed"] == 1


def test_answers_not_leaked_to_client(client, db):
    headers = register(client)
    lesson = db.scalar(select(Lesson).order_by(Lesson.id))
    data = client.post(f"/api/lessons/{lesson.id}/start", headers=headers).json()
    text = str(data)
    for ex in db.scalars(select(Exercise).where(Exercise.lesson_id == lesson.id)):
        assert ex.explanation not in text
    for item in data["lesson"]["exercises"]:
        assert "answer" not in item and "correct" not in item["payload"]


def test_mistakes_reduce_xp_and_three_mistakes_fail_the_attempt(client, db):
    headers = register(client)
    lesson = db.scalar(select(Lesson).order_by(Lesson.id))

    attempt, _ = play_lesson(client, headers, db, lesson.id, mistakes=2)
    done = client.post(f"/api/attempts/{attempt}/complete", headers=headers).json()
    assert done["xp"] == 10 and done["perfect"] is False and done["mistakes"] == 2

    # повторное прохождение с тремя ошибками подряд
    data = client.post(f"/api/lessons/{lesson.id}/start", headers=headers).json()
    attempt = data["attempt_id"]
    ex_id = data["lesson"]["exercises"][0]["id"]
    results = [
        client.post(f"/api/attempts/{attempt}/answer", headers=headers, json={"exercise_id": ex_id, "answer": {"x": 1}}).json()
        for _ in range(3)
    ]
    assert [r["hearts_left"] for r in results] == [2, 1, 0]
    assert results[-1]["failed"] is True and results[-1]["correct_answer"]
    assert client.post(f"/api/attempts/{attempt}/answer", headers=headers, json={"exercise_id": ex_id, "answer": {"x": 1}}).status_code == 409
    assert client.post(f"/api/attempts/{attempt}/complete", headers=headers).status_code == 409


def test_cannot_complete_without_solving_everything(client, db):
    headers = register(client)
    lesson = db.scalar(select(Lesson).order_by(Lesson.id))
    attempt = client.post(f"/api/lessons/{lesson.id}/start", headers=headers).json()["attempt_id"]
    assert client.post(f"/api/attempts/{attempt}/complete", headers=headers).status_code == 409


def test_attempts_are_private(client, db):
    alice = register(client, "alice@example.com")
    bob = register(client, "bob@example.com")
    lesson = db.scalar(select(Lesson).order_by(Lesson.id))
    attempt = client.post(f"/api/lessons/{lesson.id}/start", headers=alice).json()["attempt_id"]
    assert client.post(f"/api/attempts/{attempt}/complete", headers=bob).status_code == 404


def test_progress_and_streak(client, db):
    headers = register(client)
    lessons = list(db.scalars(select(Lesson).order_by(Lesson.section_id, Lesson.number)))
    attempt, _ = play_lesson(client, headers, db, lessons[0].id)
    client.post(f"/api/attempts/{attempt}/complete", headers=headers)

    progress = client.get(f"/api/courses/{course_id(client, headers)}/progress", headers=headers).json()
    assert progress["total_xp"] == 15 and progress["streak"] == 1
    assert progress["lessons_completed"] == 1 and progress["lessons_total"] == 18
    assert progress["today"]["xp"] == 15
    assert progress["accuracy_by_section"][0]["accuracy"] == 100
    assert progress["accuracy_by_section"][1]["accuracy"] is None
    assert len(progress["last_days"]) == 7


def test_streak_rules(db):
    from datetime import date

    today = date(2026, 10, 14)
    assert streak_from_days(set(), today) == 0
    assert streak_from_days({today}, today) == 1
    # сегодня ещё не занимались, но вчера и позавчера — серия жива
    assert streak_from_days({today - timedelta(days=1), today - timedelta(days=2)}, today) == 2
    # пропущен вчерашний день — серия сброшена
    assert streak_from_days({today - timedelta(days=2), today - timedelta(days=3)}, today) == 0
    assert streak_from_days({today, today - timedelta(days=1), today - timedelta(days=3)}, today) == 2


def test_daily_goal(client, db):
    headers = register(client, daily_goal_minutes=5)
    user = db.scalar(select(User))
    db.add(DailyActivity(user_id=user.id, day=user_today(user), xp=0, minutes=0))
    db.commit()
    today = client.get(f"/api/courses/{course_id(client, headers)}", headers=headers).json()["today"]
    assert today["goal_minutes"] == 5 and today["goal_reached"] is False


# ---------------------------------------------------------------- администратор

def test_admin_is_protected(client):
    headers = register(client)
    assert client.get("/api/admin/content", headers=headers).status_code == 403
    assert client.get("/api/admin/content").status_code == 401


def test_admin_edits_content_and_versions(client, db):
    admin = register(client, "admin@example.com")  # e-mail совпадает с ADMIN_EMAIL
    content = client.get("/api/admin/content", headers=admin).json()
    asutp = content["courses"][0]["id"]
    assert len(content["courses"][0]["sections"]) == 6

    sections_url = f"/api/admin/courses/{asutp}/sections"
    section = client.post(sections_url, headers=admin, json={"number": 7, "title": "Новый раздел"}).json()
    assert client.post(sections_url, headers=admin, json={"number": 7, "title": "Дубль"}).status_code == 409
    lesson = client.post(f"/api/admin/sections/{section['id']}/lessons", headers=admin, json={"number": 1, "title": "Новый урок"}).json()
    assert lesson["status"] == "draft"

    # нельзя опубликовать пустой урок
    assert client.put(f"/api/admin/lessons/{lesson['id']}", headers=admin, json={"status": "published"}).status_code == 422

    good = {
        "type": "choice",
        "payload": {"prompt": "Вопрос?", "options": ["да", "нет"]},
        "answer": {"correct": 0},
        "explanation": "Потому что.",
    }
    bad = {**good, "answer": {"correct": 9}}
    assert client.post(f"/api/admin/lessons/{lesson['id']}/exercises", headers=admin, json=bad).status_code == 422
    created = client.post(f"/api/admin/lessons/{lesson['id']}/exercises", headers=admin, json=good)
    assert created.status_code == 201

    published = client.put(f"/api/admin/lessons/{lesson['id']}", headers=admin, json={"status": "published"}).json()
    assert published["status"] == "published" and published["version"] == 1

    # правка опубликованного урока увеличивает версию
    ex_id = created.json()["id"]
    client.put(f"/api/admin/exercises/{ex_id}", headers=admin, json={**good, "explanation": "Исправлено."})
    assert client.get(f"/api/admin/lessons/{lesson['id']}", headers=admin).json()["version"] == 2

    # у пользователя новый урок появляется в конце пути
    user = register(client)
    last = [l for s in client.get(f"/api/courses/{course_id(client, user)}", headers=user).json()["sections"] for l in s["lessons"]][-1]
    assert last["id"] == lesson["id"] and last["state"] == "locked"


def test_deleting_exercise_keeps_history(client, db):
    admin = register(client, "admin@example.com")
    user = register(client)
    lesson = db.scalar(select(Lesson).order_by(Lesson.id))
    attempt, _ = play_lesson(client, user, db, lesson.id)
    client.post(f"/api/attempts/{attempt}/complete", headers=user)

    ex = db.scalar(select(Exercise).where(Exercise.lesson_id == lesson.id))
    assert client.delete(f"/api/admin/exercises/{ex.id}", headers=admin).status_code == 204

    progress = client.get(f"/api/courses/{course_id(client, user)}/progress", headers=user).json()
    assert progress["accuracy_by_section"][0]["answered"] >= 8  # история ответов сохранилась


def test_admin_import_export_roundtrip(client, db):
    admin = register(client, "admin@example.com")
    exported = client.get("/api/admin/export", headers=admin).json()
    # выгрузка — резервная копия всего контента, включая экзаменационные курсы (раздел «Экзамены»)
    assert [c["slug"] for c in exported["courses"]] == ["asutp", "tau", "circuits", "python", "exam-tau", "exam-networks"]
    assert len(exported["courses"][0]["sections"]) == 6
    assert exported["courses"][-1]["kind"] == "exam"

    stats = client.post("/api/admin/import", headers=admin, json=exported).json()
    assert stats["courses"] == 6 and stats["lessons"] == 18 + 12 + 9 + 20 + 34 + 46

    # файл только с разделами: без курса не принимается, с курсом — проверяется содержимое
    broken = {"sections": [{"number": 9, "title": "X", "lessons": [{"number": 1, "title": "Y", "exercises": [{"type": "choice", "prompt": "?", "options": ["a"], "correct": 0}]}]}]}
    r = client.post("/api/admin/import", headers=admin, json=broken)
    assert r.status_code == 422 and "курс" in r.json()["detail"]
    asutp = client.get("/api/admin/content", headers=admin).json()["courses"][0]["id"]
    r = client.post(f"/api/admin/import?course_id={asutp}", headers=admin, json=broken)
    assert r.status_code == 422 and "Раздел 9, урок 1, задание 1" in r.json()["detail"]


def test_admin_metrics(client, db):
    admin = register(client, "admin@example.com")
    user = register(client)
    lesson = db.scalar(select(Lesson).order_by(Lesson.id))
    attempt, _ = play_lesson(client, user, db, lesson.id)
    client.post(f"/api/attempts/{attempt}/complete", headers=user)

    m = client.get("/api/admin/metrics", headers=admin).json()
    assert m["users"] == 1
    assert m["first_lesson_completion"]["rate"] == 100.0
    assert m["attempts"] == {"started": 1, "completed": 1, "completion_rate": 100.0}
    assert m["avg_streak"] == 1.0
    assert m["retention_d1"]["cohort"] == 0  # пользователь зарегистрирован только что
    assert len(m["exercises"]) >= 8


def test_admin_previews_and_checks_any_exercise(client, db):
    admin = register(client, "admin@example.com")
    exercise = db.scalar(select(Exercise).where(Exercise.type == "choice").order_by(Exercise.id))

    preview = client.get(f"/api/admin/exercises/{exercise.id}/preview", headers=admin).json()
    assert preview["type"] == "choice"
    assert sorted(preview["payload"]["options"]) == sorted(exercise.payload["options"])
    assert "correct" not in preview["payload"]  # условие — как у ученика
    right = solution(exercise)
    assert preview["correct_answer"] == right["choice"]

    ok = client.post(f"/api/admin/exercises/{exercise.id}/check", headers=admin, json={"answer": right}).json()
    assert ok["correct"] is True and ok["explanation"] == exercise.explanation
    bad = client.post(f"/api/admin/exercises/{exercise.id}/check", headers=admin, json={"answer": {"choice": "нет такого"}}).json()
    assert bad["correct"] is False

    # просмотр не создаёт попыток и не попадает в статистику
    assert db.scalar(select(func.count(ExerciseResult.id))) == 0
    assert client.get("/api/admin/exercises/999999/preview", headers=admin).status_code == 404

    user = register(client)
    assert client.get(f"/api/admin/exercises/{exercise.id}/preview", headers=user).status_code == 403
    assert client.post(f"/api/admin/exercises/{exercise.id}/check", headers=user, json={"answer": right}).status_code == 403


def test_admin_lists_all_course_exercises(client, db):
    admin = register(client, "admin@example.com")
    asutp = client.get("/api/admin/content", headers=admin).json()["courses"][0]
    items = client.get(f"/api/admin/courses/{asutp['id']}/exercises", headers=admin).json()
    assert len(items) == 149
    # порядок пути курса: раздел → урок → позиция
    keys = [(i["section"]["number"], i["lesson"]["number"], i["position"]) for i in items]
    assert keys == sorted(keys)
    assert all(i["prompt"] and i["type"] for i in items)
    assert client.get("/api/admin/courses/9999/exercises", headers=admin).status_code == 404
    assert client.get(f"/api/admin/courses/{asutp['id']}/exercises", headers=register(client)).status_code == 403


def test_change_password(client):
    old = register(client, course=None)
    login = client.post("/api/auth/login", json={"email": "user@example.com", "password": "password123"})
    other_session = {"Authorization": f"Bearer {login.json()['token']}"}  # вход с другого устройства
    url = "/api/me/password"

    wrong = client.post(url, headers=old, json={"current_password": "не тот", "new_password": "newpassword1"})
    assert wrong.status_code == 400 and "текущий" in wrong.json()["detail"]
    assert client.post(url, headers=old, json={"current_password": "password123", "new_password": "short"}).status_code == 422
    assert client.post(url, headers=old, json={"current_password": "password123", "new_password": "password123"}).status_code == 422
    assert client.post(url, json={"current_password": "password123", "new_password": "newpassword1"}).status_code == 401

    ok = client.post(url, headers=old, json={"current_password": "password123", "new_password": "newpassword1"})
    assert ok.status_code == 200
    fresh = {"Authorization": f"Bearer {ok.json()['token']}"}

    # текущая вкладка продолжает работать с новым токеном, все прежние сессии завершены
    assert client.get("/api/me", headers=fresh).status_code == 200
    assert client.get("/api/me", headers=old).status_code == 401
    assert client.get("/api/me", headers=other_session).status_code == 401

    # вход — только с новым паролем
    assert client.post("/api/auth/login", json={"email": "user@example.com", "password": "password123"}).status_code == 401
    assert client.post("/api/auth/login", json={"email": "user@example.com", "password": "newpassword1"}).status_code == 200


def test_summary_counts_all_courses(client, db):
    headers = register(client)
    empty = client.get("/api/summary", headers=headers).json()
    assert empty["total_xp"] == 0 and empty["streak"] == 0 and empty["today"]["goal_minutes"] == 10

    lesson = client.get(f"/api/courses/{course_id(client, headers)}", headers=headers).json()["current_lesson_id"]
    attempt, _ = play_lesson(client, headers, db, lesson)
    client.post(f"/api/attempts/{attempt}/complete", headers=headers)
    done = client.get("/api/summary", headers=headers).json()
    assert done["total_xp"] == 15 and done["streak"] == 1 and done["today"]["xp"] == 15
    assert client.get("/api/summary").status_code == 401
