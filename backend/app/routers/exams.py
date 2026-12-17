"""Раздел «Экзамены»: курсы тестов для подготовки к экзаменам.

Экзаменационный курс — обычный курс с kind=exam: разделы курса — разделы предмета, уроки — тесты
(как правило, один тест на экзаменационный вопрос). Тест проходится без сердец: ответы принимаются
молча, в конце — процент верных, разбор ошибок и повтор только ошибок.

Итоговые тесты по курсу:
  full  — все задания курса, без таймера;
  timed — TIMED_QUESTIONS случайных заданий на TIMED_MINUTES минут. Таймер влияет только на XP:
          тест можно завершить и после истечения времени и посмотреть ошибки.

XP даётся только за первое прохождение с результатом от PASS_SCORE % (для timed — ещё и вовремя):
повторы для тренировки ничего не добавляют, поэтому рейтинг тестами не накрутить.
"""
import random
from datetime import datetime, timedelta, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import settings
from ..db import get_db
from ..deps import get_current_user
from ..exam_models import ExamAnswer, ExamAttempt
from ..exercises import EXERCISE_TYPES, check_answer, correct_text, public_payload
from ..models import Course, Exercise, Lesson, User
from ..services import add_activity, aware, published_course, published_courses, published_lessons

router = APIRouter(prefix="/api/exams", tags=["exams"])

PASS_SCORE = 80  # тест засчитан от этого процента верных
XP = {"test": 10, "full": 50, "timed": 30}  # повтор ошибок (mistakes) XP не даёт
TIMED_QUESTIONS = 20
TIMED_MINUTES = 20
# Запас на задержку сети, если тест завершают в последние секунды.
DEADLINE_GRACE = timedelta(seconds=10)
# Задания, которые проверяются сразу; «напиши код» в тесты не попадает.
EXAM_TYPES = tuple(t for t in EXERCISE_TYPES if t != "code")
FINAL_TITLES = {"full": "Итоговый тест: все вопросы", "timed": f"Итоговый тест на время ({TIMED_MINUTES} минут)"}


class ExamAnswerIn(BaseModel):
    exercise_id: int
    answer: dict


# ---------------------------------------------------------------- вспомогательное

def _now() -> datetime:
    return datetime.now(timezone.utc)


def _exam_course(db: Session, course_id: int) -> Course:
    course = published_course(db, course_id, kind="exam")
    if course is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Курс не найден")
    return course


def _usable(exercises: list[Exercise]) -> list[Exercise]:
    return [e for e in exercises if e.type in EXAM_TYPES]


def _course_exercises(db: Session, course: Course) -> list[Exercise]:
    return [e for lesson in published_lessons(db, course.id) for e in _usable(lesson.exercises)]


def _get_attempt(db: Session, attempt_id: int, user: User) -> ExamAttempt:
    attempt = db.get(ExamAttempt, attempt_id)
    if attempt is None or attempt.user_id != user.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Попытка не найдена")
    return attempt


def _attempt_exercises(db: Session, attempt: ExamAttempt) -> list[Exercise]:
    """Задания попытки в порядке показа; удалённые из курса пропускаются."""
    found = {e.id: e for e in db.scalars(select(Exercise).where(Exercise.id.in_(attempt.exercise_ids)))}
    return [found[i] for i in attempt.exercise_ids if i in found]


def _title(db: Session, attempt: ExamAttempt) -> str:
    if attempt.mode in FINAL_TITLES:
        return FINAL_TITLES[attempt.mode]
    lesson = db.get(Lesson, attempt.lesson_id) if attempt.lesson_id is not None else None
    title = lesson.title if lesson else "итоговый тест"
    return f"Работа над ошибками: {title}" if attempt.mode == "mistakes" else title


def _new_attempt(db: Session, user: User, course: Course, mode: str, exercises: list[Exercise],
                 lesson_id: int | None = None) -> dict:
    if not exercises:
        raise HTTPException(status.HTTP_409_CONFLICT, "В тесте пока нет заданий")
    attempt = ExamAttempt(
        user_id=user.id, course_id=course.id, lesson_id=lesson_id, mode=mode,
        exercise_ids=[e.id for e in exercises], total=len(exercises),
    )
    if mode == "timed":
        attempt.started_at = _now()
        attempt.deadline = attempt.started_at + timedelta(minutes=TIMED_MINUTES)
    db.add(attempt)
    db.commit()
    return _attempt_view(db, attempt)


def _attempt_view(db: Session, attempt: ExamAttempt) -> dict:
    exercises = _attempt_exercises(db, attempt)
    finished = attempt.finished_at is not None
    seconds_left = None
    if attempt.deadline is not None and not finished:
        seconds_left = max(0, int((aware(attempt.deadline) - _now()).total_seconds()))
    return {
        "attempt_id": attempt.id,
        "mode": attempt.mode,
        "course_id": attempt.course_id,
        "lesson_id": attempt.lesson_id,
        "title": _title(db, attempt),
        "pass_score": PASS_SCORE,
        "started_at": aware(attempt.started_at).isoformat(),
        "deadline": aware(attempt.deadline).isoformat() if attempt.deadline else None,
        "seconds_left": seconds_left,
        # Варианты перемешиваются одинаково при каждом запросе попытки: порядок не скачет после перезагрузки.
        "exercises": [
            {"id": e.id, "type": e.type, "payload": public_payload(e.type, e.payload, random.Random(f"{attempt.id}:{e.id}"))}
            for e in exercises
        ],
        "answers": {str(a.exercise_id): a.answer for a in attempt.answers if a.exercise_id is not None},
        "finished": finished,
        "result": _result(attempt, exercises) if finished else None,
    }


def _result(attempt: ExamAttempt, exercises: list[Exercise]) -> dict:
    """Итог попытки: разбор каждого задания и сводка по темам (какие экзаменационные вопросы повторить)."""
    answers = {a.exercise_id: a for a in attempt.answers}
    review, topics = [], {}
    for e in exercises:
        given = answers.get(e.id)
        ok = bool(given and given.is_correct)
        review.append({
            "exercise_id": e.id,
            "type": e.type,
            "topic": e.lesson.title,
            # После завершения ответы раскрываются: исходное условие и правильный ответ — для разбора на клиенте.
            "payload": e.payload,
            "answer": e.answer,
            "your_answer": given.answer if given else None,
            "correct": ok,
            "correct_answer": correct_text(e.type, e.payload, e.answer),
            "explanation": e.explanation,
        })
        topic = topics.setdefault(e.lesson_id, {"lesson_id": e.lesson_id, "title": e.lesson.title, "correct": 0, "total": 0})
        topic["total"] += 1
        topic["correct"] += ok
    spent = (aware(attempt.finished_at) - aware(attempt.started_at)).total_seconds()
    return {
        "correct": attempt.correct,
        "total": attempt.total,
        "mistakes": attempt.total - attempt.correct,
        "score": attempt.score,
        "passed": attempt.passed,
        "in_time": attempt.in_time,
        "xp": attempt.xp,
        "time_spent_seconds": int(spent),
        "by_topic": list(topics.values()),
        "review": review,
    }


def _already_rewarded(db: Session, attempt: ExamAttempt) -> bool:
    """Получал ли пользователь XP за этот тест (тот же режим, курс и урок) раньше."""
    lesson = ExamAttempt.lesson_id.is_(None) if attempt.lesson_id is None else ExamAttempt.lesson_id == attempt.lesson_id
    stmt = select(ExamAttempt.id).where(
        ExamAttempt.user_id == attempt.user_id,
        ExamAttempt.course_id == attempt.course_id,
        ExamAttempt.mode == attempt.mode,
        lesson,
        ExamAttempt.xp > 0,
        ExamAttempt.id != attempt.id,
    )
    return db.scalar(stmt.limit(1)) is not None


def _best_results(db: Session, user: User, course: Course) -> dict:
    """Лучший результат по каждому тесту: ключ — (режим, id урока или None для итоговых)."""
    stmt = select(ExamAttempt).where(
        ExamAttempt.user_id == user.id,
        ExamAttempt.course_id == course.id,
        ExamAttempt.finished_at.is_not(None),
        ExamAttempt.mode.in_(("test", "full", "timed")),
    )
    best: dict = {}
    for a in db.scalars(stmt):
        item = best.setdefault((a.mode, a.lesson_id), {"best_score": 0, "passed": False, "xp_earned": False, "attempts": 0})
        item["best_score"] = max(item["best_score"], a.score)
        item["passed"] = item["passed"] or a.passed
        item["xp_earned"] = item["xp_earned"] or a.xp > 0
        item["attempts"] += 1
    return best


_NO_RESULT = {"best_score": None, "passed": False, "xp_earned": False, "attempts": 0}


# ---------------------------------------------------------------- курсы

@router.get("")
def exam_courses(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> list[dict]:
    """Экзаменационные курсы: по одному на предмет, с числом сданных тестов."""
    result = []
    for course in published_courses(db, kind="exam"):
        best = _best_results(db, user, course)
        tests = [l for l in published_lessons(db, course.id) if _usable(l.exercises)]
        result.append({
            "id": course.id,
            "slug": course.slug,
            "title": course.title,
            "description": course.description,
            "tests_total": len(tests),
            "tests_passed": sum(1 for l in tests if best.get(("test", l.id), _NO_RESULT)["passed"]),
        })
    return result


@router.get("/{course_id}")
def exam_course(course_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    """Курс: разделы с тестами и лучшими результатами, итоговые тесты."""
    course = _exam_course(db, course_id)
    best = _best_results(db, user, course)
    sections = []
    for section in course.sections:
        tests = [
            {
                "id": lesson.id,
                "number": lesson.number,
                "title": lesson.title,
                "exercise_count": len(_usable(lesson.exercises)),
                **best.get(("test", lesson.id), _NO_RESULT),
            }
            for lesson in section.lessons
            if lesson.status == "published" and _usable(lesson.exercises)
        ]
        if tests:
            sections.append({"id": section.id, "number": section.number, "title": section.title, "tests": tests})
    total = len(_course_exercises(db, course))
    return {
        "course": {"id": course.id, "slug": course.slug, "title": course.title, "description": course.description},
        "pass_score": PASS_SCORE,
        "xp": XP,
        "sections": sections,
        "finals": {
            "full": {"title": FINAL_TITLES["full"], "exercise_count": total, **best.get(("full", None), _NO_RESULT)},
            "timed": {
                "title": FINAL_TITLES["timed"], "exercise_count": min(TIMED_QUESTIONS, total), "minutes": TIMED_MINUTES,
                **best.get(("timed", None), _NO_RESULT),
            },
        },
    }


# ---------------------------------------------------------------- попытки

@router.post("/tests/{lesson_id}/start")
def start_test(lesson_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    lesson = db.get(Lesson, lesson_id)
    if lesson is None or lesson.status != "published":
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Тест не найден")
    course = _exam_course(db, lesson.section.course_id)
    return _new_attempt(db, user, course, "test", _usable(lesson.exercises), lesson_id=lesson.id)


@router.post("/{course_id}/final/{mode}/start")
def start_final(
    course_id: int, mode: Literal["full", "timed"], user: User = Depends(get_current_user), db: Session = Depends(get_db)
) -> dict:
    course = _exam_course(db, course_id)
    exercises = _course_exercises(db, course)
    if mode == "timed":
        exercises = random.sample(exercises, min(TIMED_QUESTIONS, len(exercises)))
    return _new_attempt(db, user, course, mode, exercises)


@router.post("/attempts/{attempt_id}/retry")
def retry_mistakes(attempt_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    """Новая попытка только из заданий, на которые в завершённой попытке ответили неверно или не ответили."""
    source = _get_attempt(db, attempt_id, user)
    if source.finished_at is None:
        raise HTTPException(status.HTTP_409_CONFLICT, "Сначала завершите тест")
    course = _exam_course(db, source.course_id)
    solved = {a.exercise_id for a in source.answers if a.is_correct}
    wrong = [e for e in _attempt_exercises(db, source) if e.id not in solved]
    if not wrong:
        raise HTTPException(status.HTTP_409_CONFLICT, "Ошибок нет — повторять нечего")
    return _new_attempt(db, user, course, "mistakes", wrong, lesson_id=source.lesson_id)


@router.get("/attempts/{attempt_id}")
def get_attempt(attempt_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    """Попытка целиком: задания, данные ответы, таймер; у завершённой — итог и разбор."""
    return _attempt_view(db, _get_attempt(db, attempt_id, user))


@router.post("/attempts/{attempt_id}/answer")
def answer(attempt_id: int, body: ExamAnswerIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    """Сохраняет ответ, не сообщая, верен ли он. До завершения теста ответ можно изменить."""
    attempt = _get_attempt(db, attempt_id, user)
    if attempt.finished_at is not None:
        raise HTTPException(status.HTTP_409_CONFLICT, "Тест уже завершён")
    exercise = db.get(Exercise, body.exercise_id) if body.exercise_id in attempt.exercise_ids else None
    if exercise is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Задание не относится к этому тесту")
    correct = check_answer(exercise.type, exercise.payload, exercise.answer, body.answer)
    given = next((a for a in attempt.answers if a.exercise_id == exercise.id), None)
    if given is None:
        attempt.answers.append(ExamAnswer(exercise_id=exercise.id, is_correct=correct, answer=body.answer))
    else:
        given.is_correct, given.answer, given.answered_at = correct, body.answer, _now()
    db.commit()
    return {"answered": len(attempt.answers), "total": attempt.total}


@router.post("/attempts/{attempt_id}/finish")
def finish(attempt_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    """Завершает тест: неотвеченные задания считаются ошибками. Возвращает итог и разбор."""
    attempt = _get_attempt(db, attempt_id, user)
    if attempt.finished_at is not None:
        raise HTTPException(status.HTTP_409_CONFLICT, "Тест уже завершён")
    now = _now()
    exercises = _attempt_exercises(db, attempt)
    present = {e.id for e in exercises}
    attempt.total = len(exercises)
    attempt.correct = sum(1 for a in attempt.answers if a.is_correct and a.exercise_id in present)
    # Округляем вниз: 79,5 % — ещё не 80 %.
    attempt.score = attempt.correct * 100 // attempt.total if attempt.total else 0
    attempt.passed = attempt.score >= PASS_SCORE
    if attempt.deadline is not None:
        attempt.in_time = now <= aware(attempt.deadline) + DEADLINE_GRACE
    attempt.finished_at = now
    eligible = attempt.passed and attempt.in_time is not False and not _already_rewarded(db, attempt)
    attempt.xp = XP.get(attempt.mode, 0) if eligible else 0
    minutes = min((now - aware(attempt.started_at)).total_seconds() / 60, settings.max_attempt_minutes)
    add_activity(db, user, xp=attempt.xp, minutes=round(max(0.0, minutes), 2))
    db.commit()
    return _attempt_view(db, attempt)
