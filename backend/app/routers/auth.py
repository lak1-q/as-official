import re

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, EmailStr, Field, field_validator
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..config import settings
from ..db import get_db
from ..deps import get_current_user
from ..models import Course, User
from ..security import create_token, hash_password, verify_password
from ..services import valid_timezone

router = APIRouter(prefix="/api", tags=["account"])

GOALS = (5, 10, 15)
_TIME_RE = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")


class RegisterIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    daily_goal_minutes: int = 10
    timezone: str = "UTC"

    @field_validator("daily_goal_minutes")
    @classmethod
    def _goal(cls, v: int) -> int:
        if v not in GOALS:
            raise ValueError("Цель на день: 5, 10 или 15 минут")
        return v


class LoginIn(BaseModel):
    email: EmailStr
    password: str


class PasswordIn(BaseModel):
    current_password: str
    new_password: str


class SettingsIn(BaseModel):
    daily_goal_minutes: int | None = None
    reminder_enabled: bool | None = None
    reminder_time: str | None = None
    timezone: str | None = None
    current_course_id: int | None = None


def user_dict(user: User) -> dict:
    return {
        "id": user.id,
        "email": user.email,
        "daily_goal_minutes": user.daily_goal_minutes,
        "reminder_enabled": user.reminder_enabled,
        "reminder_time": user.reminder_time,
        "timezone": user.timezone,
        "is_admin": user.is_admin,
        "current_course_id": user.current_course_id,
    }


@router.post("/auth/register", status_code=status.HTTP_201_CREATED)
def register(body: RegisterIn, db: Session = Depends(get_db)) -> dict:
    email = body.email.lower()
    if db.scalar(select(User).where(func.lower(User.email) == email)):
        raise HTTPException(status.HTTP_409_CONFLICT, "Этот e-mail уже зарегистрирован")
    user = User(
        email=email,
        password_hash=hash_password(body.password),
        daily_goal_minutes=body.daily_goal_minutes,
        timezone=valid_timezone(body.timezone),
        is_admin=bool(settings.admin_email) and email == settings.admin_email.lower(),
    )
    db.add(user)
    db.commit()
    return {"token": create_token(user.id, user.password_hash), "user": user_dict(user)}


@router.post("/auth/login")
def login(body: LoginIn, db: Session = Depends(get_db)) -> dict:
    user = db.scalar(select(User).where(func.lower(User.email) == body.email.lower()))
    if user is None or not verify_password(body.password, user.password_hash):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Неверный e-mail или пароль")
    return {"token": create_token(user.id, user.password_hash), "user": user_dict(user)}


@router.get("/me")
def me(user: User = Depends(get_current_user)) -> dict:
    return user_dict(user)


@router.patch("/me")
def update_me(body: SettingsIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    if body.daily_goal_minutes is not None:
        if body.daily_goal_minutes not in GOALS:
            raise HTTPException(422, "Цель на день: 5, 10 или 15 минут")
        user.daily_goal_minutes = body.daily_goal_minutes
    if body.reminder_enabled is not None:
        user.reminder_enabled = body.reminder_enabled
    if body.reminder_time is not None:
        if not _TIME_RE.match(body.reminder_time):
            raise HTTPException(422, "Время напоминания в формате ЧЧ:ММ")
        user.reminder_time = body.reminder_time
    if body.timezone is not None:
        user.timezone = valid_timezone(body.timezone)
    if body.current_course_id is not None:
        course = db.get(Course, body.current_course_id)
        if course is None or course.status != "published" or course.kind != "course":
            raise HTTPException(422, "Такого курса нет")
        user.current_course_id = course.id
    db.commit()
    return user_dict(user)


@router.post("/me/password")
def change_password(body: PasswordIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    """Смена пароля. Все прежние сессии завершаются; текущая получает новый токен."""
    # 400, а не 401: неверный текущий пароль не должен разлогинивать пользователя.
    if not verify_password(body.current_password, user.password_hash):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Неверный текущий пароль")
    if not 8 <= len(body.new_password) <= 128:
        raise HTTPException(422, "Новый пароль: от 8 до 128 символов")
    if body.new_password == body.current_password:
        raise HTTPException(422, "Новый пароль совпадает с текущим")
    user.password_hash = hash_password(body.new_password)
    db.commit()
    return {"token": create_token(user.id, user.password_hash)}
