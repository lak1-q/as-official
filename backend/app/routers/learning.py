"""Курсы, путь курса, плеер урока, проверка ответов."""
from datetime import datetime, timezone
import random

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import settings
from ..db import get_db
from ..deps import get_current_user
from ..code_runner import RunnerUnavailable, run_program
from ..exercises import correct_text, public_payload
from ..grading import evaluate
from ..sandbox import CODE_LIMIT, STDIN_LIMIT
from ..models import Course, Exercise, ExerciseResult, Lesson, LessonAttempt, User
from ..services import (
    add_activity,
    aware,
    published_course,
    lesson_states,
    published_courses,
    today_stats,
    user_streak,
)

router = APIRouter(prefix="/api", tags=["learning"])


class AnswerIn(BaseModel):
    exercise_id: int
    answer: dict
    # Только для «напиши код»: ученик сдаётся и смотрит решение (засчитывается как ошибка).
    give_up: bool = False


class RunIn(BaseModel):
    code: str
    stdin: str = ""


def _get_attempt(db: Session, attempt_id: int, user: User) -> LessonAttempt:
    attempt = db.get(LessonAttempt, attempt_id)
    if attempt is None or attempt.user_id != user.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Попытка не найдена")
    return attempt


def _spent_minutes(attempt: LessonAttempt, now: datetime) -> float:
    minutes = (now - aware(attempt.started_at)).total_seconds() / 60
    return round(max(0.0, min(minutes, settings.max_attempt_minutes)), 2)


@router.get("/courses")
def courses(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> list[dict]:
    """Опубликованные курсы для экрана выбора: описание и прогресс пользователя в каждом."""
    result = []
    for course in published_courses(db):
        states = lesson_states(db, user.id, course.id)
        result.append(
            {
                "id": course.id,
                "slug": course.slug,
                "title": course.title,
                "description": course.description,
                "lessons_total": len(states),
                "lessons_completed": sum(1 for s in states.values() if s == "completed"),
                "current": course.id == user.current_course_id,
            }
        )
    return result


def require_course(db: Session, course_id: int) -> Course:
    course = published_course(db, course_id)
    if course is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Курс не найден")
    return course


@router.get("/courses/{course_id}")
def course_path(course_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    """Путь курса: разделы и уроки с состоянием для пользователя."""
    selected = require_course(db, course_id)
    states = lesson_states(db, user.id, selected.id)
    result = []
    current = None
    for section in selected.sections:
        lessons = []
        for lesson in section.lessons:
            if lesson.status != "published":
                continue
            state = states.get(lesson.id, "locked")
            if state == "available" and current is None:
                current = lesson.id
            lessons.append(
                {
                    "id": lesson.id,
                    "number": lesson.number,
                    "title": lesson.title,
                    "state": state,
                    "exercise_count": len(lesson.exercises),
                }
            )
        if lessons:
            result.append({"id": section.id, "number": section.number, "title": section.title, "lessons": lessons})
    total = sum(len(s["lessons"]) for s in result)
    done = sum(1 for s in result for l in s["lessons"] if l["state"] == "completed")
    return {
        "course": {"id": selected.id, "slug": selected.slug, "title": selected.title},
        "sections": result,
        "current_lesson_id": current,
        "lessons_total": total,
        "lessons_completed": done,
        "streak": user_streak(db, user),
        "today": today_stats(db, user),
    }


@router.post("/lessons/{lesson_id}/start")
def start_lesson(lesson_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    lesson = db.get(Lesson, lesson_id)
    if lesson is None or lesson.status != "published" or lesson.section.course.status != "published":
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Урок не найден")
    # Тесты экзаменационных курсов проходятся без сердец через /api/exams (routers/exams.py).
    if lesson.section.course.kind != "course":
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Урок не найден")
    if lesson_states(db, user.id, lesson.section.course_id).get(lesson.id) == "locked":
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Сначала пройдите предыдущие уроки")
    if not lesson.exercises:
        raise HTTPException(status.HTTP_409_CONFLICT, "В уроке пока нет заданий")

    attempt = LessonAttempt(user_id=user.id, lesson_id=lesson.id, lesson_version=lesson.version)
    db.add(attempt)
    db.commit()
    rng = random.Random()
    return {
        "attempt_id": attempt.id,
        "max_mistakes": settings.max_mistakes,
        "lesson": {
            "id": lesson.id,
            "course_id": lesson.section.course_id,
            "title": lesson.title,
            "section_title": lesson.section.title,
            "exercises": [
                {"id": e.id, "type": e.type, "payload": public_payload(e.type, e.payload, rng)}
                for e in lesson.exercises
            ],
        },
    }


@router.post("/attempts/{attempt_id}/answer")
def answer(attempt_id: int, body: AnswerIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    attempt = _get_attempt(db, attempt_id, user)
    if attempt.status != "in_progress":
        raise HTTPException(status.HTTP_409_CONFLICT, "Попытка уже завершена")
    exercise = db.get(Exercise, body.exercise_id)
    if exercise is None or exercise.lesson_id != attempt.lesson_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Задание не относится к этому уроку")

    details = None
    if exercise.type == "code" and body.give_up:
        correct = False
    else:
        correct, details = evaluate(exercise.type, exercise.payload, exercise.answer, body.answer)
    if exercise.type == "code" and not correct and not body.give_up:
        # Решение кода не прошло тесты: сердце не тратится, ученик исправляет код и проверяет снова.
        return {
            "correct": False,
            "retry": True,
            "details": details,
            "explanation": "",
            "correct_answer": "",
            "mistakes": attempt.mistakes,
            "hearts_left": max(0, settings.max_mistakes - attempt.mistakes),
            "failed": False,
        }
    db.add(ExerciseResult(attempt_id=attempt.id, exercise_id=exercise.id, is_correct=correct, answer=body.answer))
    failed = False
    if not correct:
        attempt.mistakes += 1
        if attempt.mistakes >= settings.max_mistakes:
            now = datetime.now(timezone.utc)
            attempt.status = "failed"
            attempt.finished_at = now
            add_activity(db, user, xp=0, minutes=_spent_minutes(attempt, now))
            failed = True
    db.commit()
    return {
        "correct": correct,
        "retry": False,
        "details": details,
        "explanation": exercise.explanation,
        "correct_answer": correct_text(exercise.type, exercise.payload, exercise.answer),
        "mistakes": attempt.mistakes,
        "hearts_left": max(0, settings.max_mistakes - attempt.mistakes),
        "failed": failed,
    }


@router.post("/run")
def run(body: RunIn, user: User = Depends(get_current_user)) -> dict:
    """Запуск кода ученика на сервере (песочница и кнопка «Запустить» в задачах)."""
    if len(body.code) > CODE_LIMIT or len(body.stdin) > STDIN_LIMIT:
        raise HTTPException(422, f"Код — до {CODE_LIMIT} символов, ввод — до {STDIN_LIMIT}")
    if not body.code.strip():
        raise HTTPException(422, "Напишите код")
    try:
        return run_program(body.code, body.stdin)
    except RunnerUnavailable as exc:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, str(exc)) from exc


@router.post("/attempts/{attempt_id}/complete")
def complete(attempt_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    attempt = _get_attempt(db, attempt_id, user)
    if attempt.status != "in_progress":
        raise HTTPException(status.HTTP_409_CONFLICT, "Попытка уже завершена")

    lesson = db.get(Lesson, attempt.lesson_id)
    solved = {r.exercise_id for r in attempt.results if r.is_correct}
    if not {e.id for e in lesson.exercises} <= solved:
        raise HTTPException(status.HTTP_409_CONFLICT, "Не все задания выполнены верно")

    now = datetime.now(timezone.utc)
    perfect = attempt.mistakes == 0
    attempt.xp = settings.lesson_xp + (settings.perfect_bonus_xp if perfect else 0)
    attempt.status = "completed"
    attempt.finished_at = now
    add_activity(db, user, xp=attempt.xp, minutes=_spent_minutes(attempt, now))
    db.commit()

    return {
        "xp": attempt.xp,
        "perfect": perfect,
        "mistakes": attempt.mistakes,
        "streak": user_streak(db, user),
        "today": today_stats(db, user),
    }
