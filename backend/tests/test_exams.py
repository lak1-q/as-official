"""Раздел «Экзамены»: экзаменационные курсы, тесты без сердец, итоговые тесты, XP за первое прохождение."""
import re
import tempfile
from datetime import timedelta
from pathlib import Path

import pytest
from alembic import command
from sqlalchemy import create_engine, inspect, select

from app.db import alembic_config
from app.exam_models import ExamAttempt
from app.models import Course, DailyActivity, Exercise, Lesson, Section
from app.routers.exams import PASS_SCORE, TIMED_QUESTIONS, XP

from .conftest import register
from .test_api import solution


def exam_course_id(client, headers, slug="exam-tau"):
    return next(c["id"] for c in client.get("/api/exams", headers=headers).json() if c["slug"] == slug)


def first_test(client, headers, slug="exam-tau"):
    course = client.get(f"/api/exams/{exam_course_id(client, headers, slug)}", headers=headers).json()
    return course["sections"][0]["tests"][0]


def answer_all(client, headers, db, attempt, wrong=0, skip=0):
    """Отвечает на задания попытки: первые `wrong` — неверно, последние `skip` пропускает, остальные — верно."""
    items = attempt["exercises"]
    for index, item in enumerate(items[:len(items) - skip]):
        exercise = db.get(Exercise, item["id"])
        given = {"choice": "заведомо неверный ответ"} if index < wrong else solution(exercise)
        r = client.post(f"/api/exams/attempts/{attempt['attempt_id']}/answer", headers=headers,
                        json={"exercise_id": item["id"], "answer": given})
        assert r.status_code == 200, r.text
        assert "correct" not in r.json(), "до завершения теста верность ответа не раскрывается"


def finish(client, headers, attempt):
    r = client.post(f"/api/exams/attempts/{attempt['attempt_id']}/finish", headers=headers)
    assert r.status_code == 200, r.text
    return r.json()["result"]


def total_xp(db):
    db.expire_all()
    return sum(row.xp for row in db.scalars(select(DailyActivity)))


# ---------------------------------------------------------------- контент

def test_tau_exam_content_matches_exam_questions(seeded):
    course = seeded.scalar(select(Course).where(Course.slug == "exam-tau"))
    assert course.kind == "exam" and course.status == "published" and course.description
    assert [len(s.lessons) for s in course.sections] == [5, 7, 7, 4, 7, 4]

    # Разделы 1–5 — по одному тесту на каждый из 30 экзаменационных вопросов, по порядку.
    numbers = [int(re.match(r"Вопрос (\d+)\. ", l.title).group(1)) for s in course.sections[:5] for l in s.lessons]
    assert numbers == list(range(1, 31))

    for section in course.sections:
        for lesson in section.lessons:
            assert lesson.status == "published"
            assert 6 <= len(lesson.exercises) <= 11, f"{lesson.title}: {len(lesson.exercises)} заданий"
            assert {e.type for e in lesson.exercises} <= {"choice", "matching"}, lesson.title


def test_networks_exam_covers_all_tickets_and_matches_generator(seeded):
    from content_src.networks_course import SECTIONS
    from app.cli import CONTENT_DIR
    from app.importer import read_content_dir

    course = seeded.scalar(select(Course).where(Course.slug == "exam-networks"))
    assert course.kind == "exam" and course.status == "published"
    assert course.title == "Сети и телекоммуникации" and course.number == 102
    assert [len(s.lessons) for s in course.sections] == [6, 7, 6, 7, 6, 3, 5, 2, 4]
    tickets = [l for s in course.sections[:-1] for l in s.lessons]
    assert [int(re.match(r"Билет (\d+)\. ", l.title).group(1)) for l in tickets] == list(range(1, 43))
    assert sum(len(l.exercises) for s in course.sections for l in s.lessons) == 276
    for section in course.sections:
        for lesson in section.lessons:
            assert len(lesson.exercises) == 6 and lesson.status == "published"
            assert [e.type for e in lesson.exercises] == ["choice"] * 5 + ["matching"]
            for e in lesson.exercises:
                assert e.explanation.strip()
                if e.type == "choice":
                    assert len(e.payload["options"]) == len(set(e.payload["options"])) == 4

    raw = next(c for c in read_content_dir(CONTENT_DIR)["courses"] if c["slug"] == "exam-networks")
    assert raw["sections"] == [s for _, s in SECTIONS], "JSON должен соответствовать исходнику контента"


def test_networks_course_page_and_attempts_do_not_mix_subjects(client):
    user = register(client, course=None)
    network_id = exam_course_id(client, user, "exam-networks")
    course = client.get(f"/api/exams/{network_id}", headers=user).json()
    tests = [t for s in course["sections"] for t in s["tests"]]
    assert len(tests) == 46 and course["finals"]["full"]["exercise_count"] == 276
    assert course["finals"]["timed"]["exercise_count"] == 20
    assert course["pass_score"] == PASS_SCORE
    full = client.post(f"/api/exams/{network_id}/final/full/start", headers=user).json()
    first = client.post(f"/api/exams/tests/{tests[0]['id']}/start", headers=user).json()
    assert full["course_id"] == first["course_id"] == network_id
    foreign = client.post(f"/api/exams/tests/{first_test(client, user)['id']}/start", headers=user).json()
    response = client.post(f"/api/exams/attempts/{first['attempt_id']}/answer", headers=user,
                           json={"exercise_id": foreign["exercises"][0]["id"], "answer": {"choice": "x"}})
    assert response.status_code == 404


def test_exam_courses_are_separate_from_regular_courses(client, db):
    user = register(client, course=None)
    regular_slugs = [c["slug"] for c in client.get("/api/courses", headers=user).json()]
    assert not {"exam-tau", "exam-networks"} & set(regular_slugs)

    exams = client.get("/api/exams", headers=user).json()
    assert [(c["slug"], c["tests_total"], c["tests_passed"]) for c in exams] == [("exam-tau", 34, 0), ("exam-networks", 46, 0)]

    # экзаменационный курс не открывается как обычный, его тесты — не уроки с сердцами
    for exam in exams:
        exam_id = exam["id"]
        assert client.get(f"/api/courses/{exam_id}", headers=user).status_code == 404
        assert client.patch("/api/me", headers=user, json={"current_course_id": exam_id}).status_code == 422
        assert client.post(f"/api/lessons/{first_test(client, user, exam['slug'])['id']}/start", headers=user).status_code == 404

    # обычный курс не открывается в разделе «Экзамены»
    regular = client.get("/api/courses", headers=user).json()[0]["id"]
    assert client.get(f"/api/exams/{regular}", headers=user).status_code == 404


def test_course_page_lists_tests_and_finals(client):
    user = register(client, course=None)
    course = client.get(f"/api/exams/{exam_course_id(client, user)}", headers=user).json()
    assert course["pass_score"] == PASS_SCORE
    assert [s["title"] for s in course["sections"]][0] == "Основы и классификация САУ"
    tests = [t for s in course["sections"] for t in s["tests"]]
    assert len(tests) == 34 and all(t["best_score"] is None and t["attempts"] == 0 for t in tests)
    total = sum(t["exercise_count"] for t in tests)
    assert course["finals"]["full"]["exercise_count"] == total
    assert course["finals"]["timed"]["exercise_count"] == TIMED_QUESTIONS and course["finals"]["timed"]["minutes"] == 20


# ---------------------------------------------------------------- тест по вопросу

@pytest.mark.parametrize("slug", ["exam-tau", "exam-networks"])
def test_passing_test_gives_xp_only_once(client, db, slug):
    user = register(client, course=None)
    test = first_test(client, user, slug)

    attempt = client.post(f"/api/exams/tests/{test['id']}/start", headers=user).json()
    assert attempt["mode"] == "test" and attempt["title"] == test["title"] and attempt["seconds_left"] is None
    assert len(attempt["exercises"]) == test["exercise_count"]
    assert all("correct" not in e["payload"] and "pairs" not in e["payload"] for e in attempt["exercises"])
    answer_all(client, user, db, attempt)
    result = finish(client, user, attempt)
    assert (result["score"], result["passed"], result["xp"], result["mistakes"]) == (100, True, XP["test"], 0)
    assert all(r["correct"] and r["explanation"] for r in result["review"])
    assert total_xp(db) == XP["test"]

    # повторное прохождение для тренировки XP не даёт
    again = client.post(f"/api/exams/tests/{test['id']}/start", headers=user).json()
    answer_all(client, user, db, again)
    assert finish(client, user, again)["xp"] == 0
    assert total_xp(db) == XP["test"]

    course = client.get(f"/api/exams/{exam_course_id(client, user, slug)}", headers=user).json()
    first = course["sections"][0]["tests"][0]
    assert (first["best_score"], first["passed"], first["xp_earned"], first["attempts"]) == (100, True, True, 2)
    summaries = {c["slug"]: c for c in client.get("/api/exams", headers=user).json()}
    assert summaries[slug]["tests_passed"] == 1
    assert all(c["tests_passed"] == 0 for key, c in summaries.items() if key != slug)


@pytest.mark.parametrize("slug", ["exam-tau", "exam-networks"])
def test_failed_test_shows_mistakes_and_retries_only_them(client, db, slug):
    user = register(client, course=None)
    test = first_test(client, user, slug)
    attempt = client.post(f"/api/exams/tests/{test['id']}/start", headers=user).json()
    # два неверных ответа и последний вопрос без ответа — он тоже считается ошибкой
    answer_all(client, user, db, attempt, wrong=2, skip=1)

    result = finish(client, user, attempt)
    total = len(attempt["exercises"])
    assert result["correct"] == total - 3 and result["mistakes"] == 3
    assert result["score"] == (total - 3) * 100 // total and not result["passed"] and result["xp"] == 0
    wrong = [r for r in result["review"] if not r["correct"]]
    assert len(wrong) == 3 and all(r["correct_answer"] for r in wrong)
    assert wrong[-1]["your_answer"] is None
    assert result["by_topic"] == [{"lesson_id": test["id"], "title": test["title"], "correct": total - 3, "total": total}]
    assert total_xp(db) == 0

    retry = client.post(f"/api/exams/attempts/{attempt['attempt_id']}/retry", headers=user).json()
    assert retry["mode"] == "mistakes" and retry["title"].startswith("Работа над ошибками")
    assert [e["id"] for e in retry["exercises"]] == [r["exercise_id"] for r in wrong]
    answer_all(client, user, db, retry)
    retried = finish(client, user, retry)
    assert retried["passed"] and retried["xp"] == 0, "повтор ошибок XP не даёт"

    # повтор ошибок не засчитывает сам тест
    course = client.get(f"/api/exams/{exam_course_id(client, user, slug)}", headers=user).json()
    assert course["sections"][0]["tests"][0]["passed"] is False
    assert client.post(f"/api/exams/attempts/{retry['attempt_id']}/retry", headers=user).status_code == 409


def test_answers_can_be_changed_until_finish(client, db):
    user = register(client, course=None)
    attempt = client.post(f"/api/exams/tests/{first_test(client, user)['id']}/start", headers=user).json()
    url = f"/api/exams/attempts/{attempt['attempt_id']}"
    first = attempt["exercises"][0]
    exercise = db.get(Exercise, first["id"])

    assert client.post(f"{url}/answer", headers=user, json={"exercise_id": first["id"], "answer": {"choice": "нет"}}).json()["answered"] == 1
    r = client.post(f"{url}/answer", headers=user, json={"exercise_id": first["id"], "answer": solution(exercise)})
    assert r.json() == {"answered": 1, "total": len(attempt["exercises"])}

    state = client.get(url, headers=user).json()
    assert state["answers"] == {str(first["id"]): solution(exercise)} and state["finished"] is False
    # варианты перемешаны одинаково при каждом запросе попытки
    assert state["exercises"] == attempt["exercises"]

    result = finish(client, user, attempt)
    assert result["review"][0]["correct"] is True
    assert client.post(f"{url}/answer", headers=user, json={"exercise_id": first["id"], "answer": {}}).status_code == 409
    assert client.post(f"{url}/finish", headers=user).status_code == 409
    assert client.get(url, headers=user).json()["result"]["correct"] == 1


def test_attempt_access_checks(client):
    owner = register(client, "owner@example.com", course=None)
    other = register(client, "other@example.com", course=None)
    test = first_test(client, owner)
    attempt = client.post(f"/api/exams/tests/{test['id']}/start", headers=owner).json()
    url = f"/api/exams/attempts/{attempt['attempt_id']}"

    assert client.get(url, headers=other).status_code == 404
    assert client.post(f"{url}/finish", headers=other).status_code == 404
    assert client.post(f"{url}/answer", headers=owner, json={"exercise_id": 999999, "answer": {}}).status_code == 404
    assert client.post(f"{url}/retry", headers=owner).status_code == 409, "незавершённый тест нельзя повторять"
    assert client.post("/api/exams/tests/999999/start", headers=owner).status_code == 404
    assert client.get("/api/exams").status_code == 401


# ---------------------------------------------------------------- итоговые тесты

@pytest.mark.parametrize(("slug", "topics"), [("exam-tau", 34), ("exam-networks", 46)])
def test_full_final_contains_every_exercise(client, db, slug, topics):
    user = register(client, course=None)
    exam_id = exam_course_id(client, user, slug)
    attempt = client.post(f"/api/exams/{exam_id}/final/full/start", headers=user).json()
    expected = db.scalars(
        select(Exercise.id).join(Lesson).join(Section).where(Section.course_id == exam_id)
        .order_by(Section.number, Lesson.number, Exercise.position)
    ).all()
    assert [e["id"] for e in attempt["exercises"]] == expected
    assert attempt["deadline"] is None

    answer_all(client, user, db, attempt)
    result = finish(client, user, attempt)
    assert result["passed"] and result["xp"] == XP["full"]
    assert len(result["by_topic"]) == topics


@pytest.mark.parametrize("slug", ["exam-tau", "exam-networks"])
def test_timed_final_gives_xp_only_in_time(client, db, slug):
    user = register(client, course=None)
    exam_id = exam_course_id(client, user, slug)

    attempt = client.post(f"/api/exams/{exam_id}/final/timed/start", headers=user).json()
    assert len(attempt["exercises"]) == TIMED_QUESTIONS == len({e["id"] for e in attempt["exercises"]})
    assert 19 * 60 < attempt["seconds_left"] <= 20 * 60

    # время вышло: тест всё равно можно завершить и посмотреть ошибки, но без XP
    late = db.get(ExamAttempt, attempt["attempt_id"])
    late.started_at -= timedelta(minutes=25)
    late.deadline -= timedelta(minutes=25)
    db.commit()
    assert client.get(f"/api/exams/attempts/{attempt['attempt_id']}", headers=user).json()["seconds_left"] == 0
    answer_all(client, user, db, attempt)
    result = finish(client, user, attempt)
    assert (result["passed"], result["in_time"], result["xp"]) == (True, False, 0)
    assert len(result["review"]) == TIMED_QUESTIONS

    # вовремя — XP за первое такое прохождение
    attempt = client.post(f"/api/exams/{exam_id}/final/timed/start", headers=user).json()
    answer_all(client, user, db, attempt)
    result = finish(client, user, attempt)
    assert (result["in_time"], result["xp"]) == (True, XP["timed"])
    assert total_xp(db) == XP["timed"]

    timed = client.get(f"/api/exams/{exam_id}", headers=user).json()["finals"]["timed"]
    assert (timed["best_score"], timed["xp_earned"], timed["attempts"]) == (100, True, 2)


def test_unknown_final_mode_is_rejected(client):
    user = register(client, course=None)
    assert client.post(f"/api/exams/{exam_course_id(client, user)}/final/quick/start", headers=user).status_code == 422


# ---------------------------------------------------------------- миграция

def test_migration_adds_course_kind_and_exam_tables():
    path = Path(tempfile.mkdtemp(prefix="asutp-migrate-"), "exams.db")
    engine = create_engine(f"sqlite:///{path.as_posix()}")
    with engine.begin() as conn:
        command.upgrade(alembic_config(conn), "head")
    with engine.connect() as conn:
        assert "kind" in {c["name"] for c in inspect(conn).get_columns("courses")}
        assert {"exam_attempts", "exam_answers"} <= set(inspect(conn).get_table_names())
    with engine.begin() as conn:
        command.downgrade(alembic_config(conn), "0002")
    with engine.connect() as conn:
        assert "kind" not in {c["name"] for c in inspect(conn).get_columns("courses")}
        assert "exam_attempts" not in inspect(conn).get_table_names()
