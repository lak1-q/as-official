"""Админка контента: курсы, уроки и задания редактируются прямо в базе."""
import re
from datetime import date, timedelta
from typing import Any
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Body, Depends, HTTPException, Query, status
from pydantic import BaseModel
from sqlalchemy import case, func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..db import get_db
from ..deps import require_admin
from ..exercises import ExerciseError, correct_text, public_payload, validate_exercise
from ..grading import evaluate
from ..importer import ContentError, export_content, import_content
from ..models import Course, DailyActivity, Exercise, ExerciseResult, Lesson, LessonAttempt, Section, User
from ..services import aware, published_courses, published_lessons, streak_from_days, user_today, valid_timezone

router = APIRouter(prefix="/api/admin", tags=["admin"], dependencies=[Depends(require_admin)])

STATUSES = ("draft", "published", "archived")
_SLUG_RE = re.compile(r"^[a-z0-9][a-z0-9-]{0,63}$")


class CourseIn(BaseModel):
    slug: str
    number: int
    title: str
    description: str = ""
    status: str | None = None


class SectionIn(BaseModel):
    number: int
    title: str


class LessonIn(BaseModel):
    number: int | None = None
    title: str | None = None
    status: str | None = None


class ExerciseIn(BaseModel):
    type: str
    payload: dict[str, Any]
    answer: dict[str, Any]
    explanation: str = ""
    position: int | None = None


def _commit(db: Session, conflict_message: str) -> None:
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, conflict_message)


def _validate(body: ExerciseIn) -> None:
    try:
        validate_exercise(body.type, body.payload, body.answer)
    except ExerciseError as exc:
        raise HTTPException(422, str(exc))


def _touch(lesson: Lesson) -> None:
    """Правка опубликованного урока увеличивает его версию."""
    if lesson.status == "published":
        lesson.version += 1


def _renumber(db: Session, lesson: Lesson) -> None:
    db.flush()
    db.refresh(lesson)
    for index, exercise in enumerate(sorted(lesson.exercises, key=lambda e: (e.position, e.id))):
        exercise.position = index


def _exercise_dict(e: Exercise) -> dict:
    return {"id": e.id, "position": e.position, "type": e.type, "payload": e.payload, "answer": e.answer, "explanation": e.explanation}


def _lesson_dict(lesson: Lesson, with_exercises: bool = False) -> dict:
    data = {
        "id": lesson.id,
        "section_id": lesson.section_id,
        "number": lesson.number,
        "title": lesson.title,
        "status": lesson.status,
        "version": lesson.version,
        "exercise_count": len(lesson.exercises),
    }
    if with_exercises:
        data["exercises"] = [_exercise_dict(e) for e in lesson.exercises]
    return data


# ---------------------------------------------------------------- структура

def _section_dict(section: Section) -> dict:
    return {
        "id": section.id,
        "course_id": section.course_id,
        "number": section.number,
        "title": section.title,
        "lessons": [_lesson_dict(l) for l in section.lessons],
    }


def _course_dict(course: Course) -> dict:
    return {
        "id": course.id,
        "slug": course.slug,
        "number": course.number,
        "title": course.title,
        "description": course.description,
        "status": course.status,
        "sections": [_section_dict(s) for s in course.sections],
    }


def _get_course(db: Session, course_id: int) -> Course:
    course = db.get(Course, course_id)
    if course is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Курс не найден")
    return course


@router.get("/content")
def content(db: Session = Depends(get_db)) -> dict:
    courses = db.scalars(select(Course).order_by(Course.number)).all()
    return {"courses": [_course_dict(c) for c in courses]}


def _apply_course(course: Course, body: CourseIn) -> None:
    if not _SLUG_RE.match(body.slug):
        raise HTTPException(422, "Код курса: латиница в нижнем регистре, цифры и дефис")
    if not body.title.strip():
        raise HTTPException(422, "Нужно название курса")
    if body.status is not None and body.status not in STATUSES:
        raise HTTPException(422, f"Статус: {', '.join(STATUSES)}")
    course.slug, course.number, course.title = body.slug, body.number, body.title.strip()
    course.description = body.description.strip()
    if body.status is not None:
        course.status = body.status


@router.post("/courses", status_code=status.HTTP_201_CREATED)
def create_course(body: CourseIn, db: Session = Depends(get_db)) -> dict:
    course = Course(status="draft")
    _apply_course(course, body)
    db.add(course)
    _commit(db, "Курс с таким кодом или номером уже есть")
    return _course_dict(course)


@router.put("/courses/{course_id}")
def update_course(course_id: int, body: CourseIn, db: Session = Depends(get_db)) -> dict:
    course = _get_course(db, course_id)
    _apply_course(course, body)
    _commit(db, "Курс с таким кодом или номером уже есть")
    return _course_dict(course)


@router.delete("/courses/{course_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_course(course_id: int, db: Session = Depends(get_db)) -> None:
    course = _get_course(db, course_id)
    # Явно, а не через ON DELETE SET NULL: SQLite без PRAGMA foreign_keys его не выполняет.
    db.execute(update(User).where(User.current_course_id == course.id).values(current_course_id=None))
    db.delete(course)
    db.commit()


@router.get("/courses/{course_id}/exercises")
def course_exercises(course_id: int, db: Session = Depends(get_db)) -> list[dict]:
    """Все задания курса по порядку (раздел → урок → позиция) — для просмотра любого вопроса."""
    course = _get_course(db, course_id)
    return [
        {
            "id": e.id,
            "type": e.type,
            "prompt": e.payload.get("prompt", ""),
            "position": e.position,
            "section": {"number": s.number, "title": s.title},
            "lesson": {"id": l.id, "number": l.number, "title": l.title, "status": l.status},
        }
        for s in course.sections
        for l in s.lessons
        for e in l.exercises
    ]


@router.post("/courses/{course_id}/sections", status_code=status.HTTP_201_CREATED)
def create_section(course_id: int, body: SectionIn, db: Session = Depends(get_db)) -> dict:
    _get_course(db, course_id)
    section = Section(course_id=course_id, number=body.number, title=body.title)
    db.add(section)
    _commit(db, "Раздел с таким номером уже есть в курсе")
    return _section_dict(section)


@router.put("/sections/{section_id}")
def update_section(section_id: int, body: SectionIn, db: Session = Depends(get_db)) -> dict:
    section = db.get(Section, section_id)
    if section is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Раздел не найден")
    section.number, section.title = body.number, body.title
    _commit(db, "Раздел с таким номером уже есть в курсе")
    return {"id": section.id, "number": section.number, "title": section.title}


@router.delete("/sections/{section_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_section(section_id: int, db: Session = Depends(get_db)) -> None:
    section = db.get(Section, section_id)
    if section is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Раздел не найден")
    db.delete(section)
    db.commit()


@router.post("/sections/{section_id}/lessons", status_code=status.HTTP_201_CREATED)
def create_lesson(section_id: int, body: LessonIn, db: Session = Depends(get_db)) -> dict:
    if db.get(Section, section_id) is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Раздел не найден")
    if body.number is None or not body.title:
        raise HTTPException(422, "Нужны номер и название урока")
    if body.status not in (None, *STATUSES):
        raise HTTPException(422, f"Статус: {', '.join(STATUSES)}")
    lesson = Lesson(section_id=section_id, number=body.number, title=body.title, status=body.status or "draft")
    db.add(lesson)
    _commit(db, "Урок с таким номером уже есть в разделе")
    return _lesson_dict(lesson)


@router.get("/lessons/{lesson_id}")
def get_lesson(lesson_id: int, db: Session = Depends(get_db)) -> dict:
    lesson = db.get(Lesson, lesson_id)
    if lesson is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Урок не найден")
    return _lesson_dict(lesson, with_exercises=True)


@router.put("/lessons/{lesson_id}")
def update_lesson(lesson_id: int, body: LessonIn, db: Session = Depends(get_db)) -> dict:
    lesson = db.get(Lesson, lesson_id)
    if lesson is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Урок не найден")
    if body.status is not None:
        if body.status not in STATUSES:
            raise HTTPException(422, f"Статус: {', '.join(STATUSES)}")
        if body.status == "published" and not lesson.exercises:
            raise HTTPException(422, "Нельзя опубликовать урок без заданий")
        lesson.status = body.status
    if body.number is not None:
        lesson.number = body.number
    if body.title is not None:
        lesson.title = body.title
    _commit(db, "Урок с таким номером уже есть в разделе")
    return _lesson_dict(lesson)


@router.delete("/lessons/{lesson_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_lesson(lesson_id: int, db: Session = Depends(get_db)) -> None:
    lesson = db.get(Lesson, lesson_id)
    if lesson is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Урок не найден")
    db.delete(lesson)
    db.commit()


# ---------------------------------------------------------------- задания

@router.post("/lessons/{lesson_id}/exercises", status_code=status.HTTP_201_CREATED)
def create_exercise(lesson_id: int, body: ExerciseIn, db: Session = Depends(get_db)) -> dict:
    lesson = db.get(Lesson, lesson_id)
    if lesson is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Урок не найден")
    _validate(body)
    position = body.position if body.position is not None else len(lesson.exercises)
    exercise = Exercise(
        lesson_id=lesson.id, position=position, type=body.type, payload=body.payload,
        answer=body.answer, explanation=body.explanation,
    )
    db.add(exercise)
    _touch(lesson)
    _renumber(db, lesson)
    db.commit()
    return _exercise_dict(exercise)


@router.put("/exercises/{exercise_id}")
def update_exercise(exercise_id: int, body: ExerciseIn, db: Session = Depends(get_db)) -> dict:
    exercise = db.get(Exercise, exercise_id)
    if exercise is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Задание не найдено")
    _validate(body)
    exercise.type, exercise.payload, exercise.answer = body.type, body.payload, body.answer
    exercise.explanation = body.explanation
    if body.position is not None:
        exercise.position = body.position
    lesson = exercise.lesson
    _touch(lesson)
    _renumber(db, lesson)
    db.commit()
    return _exercise_dict(exercise)


@router.delete("/exercises/{exercise_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_exercise(exercise_id: int, db: Session = Depends(get_db)) -> None:
    exercise = db.get(Exercise, exercise_id)
    if exercise is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Задание не найдено")
    lesson = exercise.lesson
    # Сохраняем историю ответов: результат остаётся, ссылка на задание обнуляется.
    for result in db.scalars(select(ExerciseResult).where(ExerciseResult.exercise_id == exercise.id)).all():
        result.exercise_id = None
    db.delete(exercise)
    _touch(lesson)
    _renumber(db, lesson)
    db.commit()


# ---------------------------------------------------------------- просмотр задания глазами ученика

class PreviewAnswerIn(BaseModel):
    answer: dict[str, Any]


def _get_exercise(db: Session, exercise_id: int) -> Exercise:
    exercise = db.get(Exercise, exercise_id)
    if exercise is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Задание не найдено")
    return exercise


@router.get("/exercises/{exercise_id}/preview")
def preview_exercise(exercise_id: int, db: Session = Depends(get_db)) -> dict:
    """Задание в том виде, в каком его получает ученик (варианты перемешаны), плюс правильный ответ для автора."""
    exercise = _get_exercise(db, exercise_id)
    return {
        "id": exercise.id,
        "type": exercise.type,
        "payload": public_payload(exercise.type, exercise.payload),
        "correct_answer": correct_text(exercise.type, exercise.payload, exercise.answer),
        "explanation": exercise.explanation,
    }


@router.post("/exercises/{exercise_id}/check")
def check_preview_answer(exercise_id: int, body: PreviewAnswerIn, db: Session = Depends(get_db)) -> dict:
    """Проверка ответа в режиме просмотра: та же логика, что у ученика, но без попытки, сердец и статистики."""
    exercise = _get_exercise(db, exercise_id)
    correct, details = evaluate(exercise.type, exercise.payload, exercise.answer, body.answer)
    return {
        "correct": correct,
        "details": details,
        "correct_answer": correct_text(exercise.type, exercise.payload, exercise.answer),
        "explanation": exercise.explanation,
    }


# ---------------------------------------------------------------- импорт / экспорт

@router.post("/import")
def import_json(
    data: Any = Body(...),
    course_id: int | None = Query(None, description="Курс для файла, в котором только разделы"),
    db: Session = Depends(get_db),
) -> dict:
    course = _get_course(db, course_id) if course_id is not None else None
    try:
        return import_content(db, data, course=course)
    except ContentError as exc:
        raise HTTPException(422, str(exc))


@router.get("/export")
def export_json(db: Session = Depends(get_db)) -> dict:
    return export_content(db)


# ---------------------------------------------------------------- метрики успеха (раздел 11 MVP)

def _registration_day(user: User) -> date:
    return aware(user.created_at).astimezone(ZoneInfo(valid_timezone(user.timezone))).date()


def _retention(db: Session, users: list[User], days_after: int) -> dict:
    """Доля пользователей, вернувшихся ровно на N-й день после регистрации (среди тех, у кого этот день уже наступил)."""
    cohort = [u for u in users if user_today(u) >= _registration_day(u) + timedelta(days=days_after)]
    if not cohort:
        return {"cohort": 0, "returned": 0, "rate": None}
    returned = 0
    for user in cohort:
        row = db.get(DailyActivity, (user.id, _registration_day(user) + timedelta(days=days_after)))
        if row and row.xp > 0:
            returned += 1
    return {"cohort": len(cohort), "returned": returned, "rate": round(returned / len(cohort) * 100, 1)}


@router.get("/metrics")
def metrics(db: Session = Depends(get_db)) -> dict:
    users = list(db.scalars(select(User).where(User.is_admin.is_(False))).all())
    # Первый урок — первый опубликованный урок любого курса.
    first_lessons = [lessons[0].id for c in published_courses(db) if (lessons := published_lessons(db, c.id))]

    first_done = 0
    if first_lessons:
        first_done = db.scalar(
            select(func.count(func.distinct(LessonAttempt.user_id))).where(
                LessonAttempt.lesson_id.in_(first_lessons), LessonAttempt.status == "completed"
            )
        ) or 0

    started = db.scalar(select(func.count(LessonAttempt.id))) or 0
    completed = db.scalar(select(func.count(LessonAttempt.id)).where(LessonAttempt.status == "completed")) or 0

    streaks = []
    for user in users:
        days = {row.day for row in db.scalars(select(DailyActivity).where(DailyActivity.user_id == user.id)) if row.xp > 0}
        if days:
            streaks.append(streak_from_days(days, user_today(user)))

    stmt = (
        select(
            Exercise.id, Course.title, Section.number, Lesson.number, Exercise.position, Exercise.type,
            func.count(ExerciseResult.id), func.sum(case((ExerciseResult.is_correct, 1), else_=0)),
        )
        .select_from(Exercise)
        .join(Lesson, Lesson.id == Exercise.lesson_id)
        .join(Section, Section.id == Lesson.section_id)
        .join(Course, Course.id == Section.course_id)
        .join(ExerciseResult, ExerciseResult.exercise_id == Exercise.id)
        .group_by(Exercise.id, Course.number, Course.title, Section.number, Lesson.number, Exercise.position, Exercise.type)
        .order_by(Course.number, Section.number, Lesson.number, Exercise.position)
    )
    exercises = []
    for ex_id, course, sec, les, pos, type_, answered, correct in db.execute(stmt).all():
        correct = int(correct or 0)
        rate = round(correct / answered * 100)
        exercises.append(
            {
                "exercise_id": ex_id, "course": course, "section": sec, "lesson": les, "position": pos + 1, "type": type_,
                "answered": answered, "accuracy": rate, "flagged": answered >= 5 and not 40 <= rate <= 90,
            }
        )

    return {
        "users": len(users),
        "first_lesson_completion": {
            "completed": first_done, "of": len(users),
            "rate": round(first_done / len(users) * 100, 1) if users else None,
        },
        "retention_d1": _retention(db, users, 1),
        "retention_d7": _retention(db, users, 7),
        "attempts": {
            "started": started, "completed": completed,
            "completion_rate": round(completed / started * 100, 1) if started else None,
        },
        "avg_streak": round(sum(streaks) / len(streaks), 1) if streaks else None,
        "exercises": exercises,
    }
