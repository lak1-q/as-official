"""Бизнес-логика: дни пользователя, серия, дневная цель, состояние пути курса."""
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from sqlalchemy import select
from sqlalchemy.orm import Session

from .models import Course, DailyActivity, Lesson, LessonAttempt, Section, User


def aware(dt: datetime) -> datetime:
    """SQLite возвращает datetime без часового пояса — считаем такие значения UTC."""
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def valid_timezone(name: str | None) -> str:
    try:
        ZoneInfo(name or "UTC")
        return name or "UTC"
    except (ZoneInfoNotFoundError, ValueError, OSError):
        return "UTC"


def user_now(user: User) -> datetime:
    return datetime.now(ZoneInfo(valid_timezone(user.timezone)))


def user_today(user: User) -> date:
    return user_now(user).date()


# ---------------------------------------------------------------- серия и дневная цель

def activity_days(db: Session, user_id: int) -> dict[date, DailyActivity]:
    rows = db.scalars(select(DailyActivity).where(DailyActivity.user_id == user_id)).all()
    return {row.day: row for row in rows}


def streak_from_days(days_with_xp: set[date], today: date) -> int:
    """Дни подряд с хотя бы одним уроком. Серия не рвётся, пока сегодняшний день ещё не закончился."""
    cursor = today if today in days_with_xp else today - timedelta(days=1)
    count = 0
    while cursor in days_with_xp:
        count += 1
        cursor -= timedelta(days=1)
    return count


def user_streak(db: Session, user: User) -> int:
    days = {d for d, row in activity_days(db, user.id).items() if row.xp > 0}
    return streak_from_days(days, user_today(user))


def today_stats(db: Session, user: User) -> dict:
    row = db.get(DailyActivity, (user.id, user_today(user)))
    minutes = round(row.minutes, 1) if row else 0.0
    xp = row.xp if row else 0
    return {
        "xp": xp,
        "minutes": minutes,
        "goal_minutes": user.daily_goal_minutes,
        "goal_reached": minutes >= user.daily_goal_minutes,
    }


def add_activity(db: Session, user: User, xp: int, minutes: float) -> None:
    day = user_today(user)
    row = db.get(DailyActivity, (user.id, day))
    if row is None:
        row = DailyActivity(user_id=user.id, day=day, xp=0, minutes=0.0)
        db.add(row)
    row.xp += xp
    row.minutes += minutes


# ---------------------------------------------------------------- путь курса

def published_courses(db: Session, kind: str = "course") -> list[Course]:
    """Опубликованные курсы одного вида: обычные (course) или экзаменационные (exam)."""
    stmt = select(Course).where(Course.status == "published", Course.kind == kind).order_by(Course.number)
    return list(db.scalars(stmt).all())


def published_course(db: Session, course_id: int, kind: str = "course") -> Course | None:
    course = db.get(Course, course_id)
    return course if course is not None and course.status == "published" and course.kind == kind else None


def published_lessons(db: Session, course_id: int) -> list[Lesson]:
    stmt = (
        select(Lesson)
        .join(Section)
        .where(Section.course_id == course_id, Lesson.status == "published")
        .order_by(Section.number, Lesson.number)
    )
    return list(db.scalars(stmt).all())


def completed_lesson_ids(db: Session, user_id: int) -> set[int]:
    stmt = select(LessonAttempt.lesson_id).where(
        LessonAttempt.user_id == user_id, LessonAttempt.status == "completed"
    )
    return set(db.scalars(stmt).all())


def lesson_states(db: Session, user_id: int, course_id: int) -> dict[int, str]:
    """Уроки курса: completed — пройден, available — следующий по порядку, locked — закрыт."""
    done = completed_lesson_ids(db, user_id)
    states: dict[int, str] = {}
    previous_done = True
    for lesson in published_lessons(db, course_id):
        if lesson.id in done:
            states[lesson.id] = "completed"
            previous_done = True
        elif previous_done:
            states[lesson.id] = "available"
            previous_done = False
        else:
            states[lesson.id] = "locked"
    return states
