from datetime import timedelta

from fastapi import APIRouter, Depends
from sqlalchemy import case, func, select
from sqlalchemy.orm import Session

from ..db import get_db
from ..deps import get_current_user
from ..models import DailyActivity, ExerciseResult, Lesson, LessonAttempt, Section, User
from ..services import activity_days, lesson_states, today_stats, user_streak, user_today
from .learning import require_course

router = APIRouter(prefix="/api", tags=["progress"])


@router.get("/courses/{course_id}/progress")
def progress(course_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    """Прогресс в курсе. XP, серия и дневная цель общие для всех курсов; уроки и точность — по этому курсу."""
    course = require_course(db, course_id)
    days = activity_days(db, user.id)
    today = user_today(user)
    states = lesson_states(db, user.id, course.id)

    last_days = []
    for offset in range(6, -1, -1):
        day = today - timedelta(days=offset)
        row = days.get(day)
        last_days.append({"day": day.isoformat(), "xp": row.xp if row else 0, "minutes": round(row.minutes, 1) if row else 0})

    stmt = (
        select(
            Section.id,
            Section.number,
            Section.title,
            func.count(ExerciseResult.id),
            func.sum(case((ExerciseResult.is_correct, 1), else_=0)),
        )
        .select_from(Section)
        .outerjoin(Lesson, Lesson.section_id == Section.id)
        .outerjoin(
            LessonAttempt,
            (LessonAttempt.lesson_id == Lesson.id) & (LessonAttempt.user_id == user.id),
        )
        .outerjoin(ExerciseResult, ExerciseResult.attempt_id == LessonAttempt.id)
        .where(Section.course_id == course.id, Lesson.status == "published")
        .group_by(Section.id, Section.number, Section.title)
        .order_by(Section.number)
    )
    accuracy = []
    for section_id, number, title, answered, correct in db.execute(stmt).all():
        correct = int(correct or 0)
        accuracy.append(
            {
                "section_id": section_id,
                "number": number,
                "title": title,
                "answered": answered,
                "correct": correct,
                "accuracy": round(correct / answered * 100) if answered else None,
            }
        )

    return {
        "course": {"id": course.id, "title": course.title},
        "total_xp": sum(row.xp for row in days.values()),
        "streak": user_streak(db, user),
        "lessons_completed": sum(1 for s in states.values() if s == "completed"),
        "lessons_total": len(states),
        "today": today_stats(db, user),
        "last_days": last_days,
        "accuracy_by_section": accuracy,
    }


@router.get("/summary")
def summary(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    """Общая статистика для главной страницы: XP, серия и дневная цель — по всем курсам."""
    return {
        "total_xp": sum(row.xp for row in activity_days(db, user.id).values()),
        "streak": user_streak(db, user),
        "today": today_stats(db, user),
    }


LEADERBOARD_SIZE = 10


def public_name(email: str) -> str:
    """Чужие адреса не показываем: только первые буквы имени ящика."""
    local = email.split("@")[0]
    return f"{local[:2]}***"


@router.get("/leaderboard")
def leaderboard(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    """Таблица лидеров по очкам (XP за всё время): первые места и место текущего пользователя.

    При равенстве очков место общее (1, 2, 2, 4). В топ попадают только те, у кого есть очки.
    """
    xp = func.coalesce(func.sum(DailyActivity.xp), 0)
    rows = db.execute(
        select(User.id, User.email, xp.label("xp"))
        .outerjoin(DailyActivity, DailyActivity.user_id == User.id)
        .group_by(User.id, User.email)
        .order_by(xp.desc(), User.id)
    ).all()

    ranked, place, previous = [], 0, None
    for index, row in enumerate(rows):
        if row.xp != previous:
            place, previous = index + 1, row.xp
        ranked.append({"place": place, "name": public_name(row.email), "xp": int(row.xp), "me": row.id == user.id})

    me = next(r for r in ranked if r["me"])
    return {
        "top": [r for r in ranked if r["xp"] > 0][:LEADERBOARD_SIZE],
        "me": me,
        "total": len(ranked),
    }
