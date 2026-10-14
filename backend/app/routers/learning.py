"""Путь курса, плеер урока, проверка ответов."""
from datetime import datetime, timezone
import random

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import settings
from ..db import get_db
from ..deps import get_current_user
from ..exercises import check_answer, correct_text, public_payload
from ..models import Exercise, ExerciseResult, Lesson, LessonAttempt, Section, User
from ..services import (
    add_activity,
    aware,
    lesson_states,
    today_stats,
    user_streak,
)

router = APIRouter(prefix="/api", tags=["learning"])


class AnswerIn(BaseModel):
    exercise_id: int
    answer: dict


def _get_attempt(db: Session, attempt_id: int, user: User) -> LessonAttempt:
    attempt = db.get(LessonAttempt, attempt_id)
    if attempt is None or attempt.user_id != user.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Попытка не найдена")
    return attempt


def _spent_minutes(attempt: LessonAttempt, now: datetime) -> float:
    minutes = (now - aware(attempt.started_at)).total_seconds() / 60
    return round(max(0.0, min(minutes, settings.max_attempt_minutes)), 2)


@router.get("/course")
def course(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    states = lesson_states(db, user.id)
    sections = db.scalars(select(Section).order_by(Section.number)).all()
    result = []
    current = None
    for section in sections:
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
    if lesson is None or lesson.status != "published":
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Урок не найден")
    if lesson_states(db, user.id).get(lesson.id) == "locked":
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

    correct = check_answer(exercise.type, exercise.payload, exercise.answer, body.answer)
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
        "explanation": exercise.explanation,
        "correct_answer": correct_text(exercise.type, exercise.payload, exercise.answer),
        "mistakes": attempt.mistakes,
        "hearts_left": max(0, settings.max_mistakes - attempt.mistakes),
        "failed": failed,
    }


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
        "lessons": {
            "completed": len(lesson_states_completed(db, user)),
        },
    }


def lesson_states_completed(db: Session, user: User) -> list[int]:
    return [lid for lid, state in lesson_states(db, user.id).items() if state == "completed"]
