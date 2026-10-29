"""Раздел «Экзамены»: попытки тестов и ответы в них.

Контент (курс kind=exam, разделы, тесты-уроки, задания) хранится в общих таблицах models.py,
а прохождение — здесь, отдельно от попыток уроков: у тестов нет сердец, результат считается в конце.
"""
from datetime import datetime

from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .db import Base
from .models import JsonType, utcnow


class ExamAttempt(Base):
    __tablename__ = "exam_attempts"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    course_id: Mapped[int] = mapped_column(ForeignKey("courses.id", ondelete="CASCADE"), index=True)
    # Тест по экзаменационному вопросу (и повтор его ошибок); у итоговых тестов — NULL.
    lesson_id: Mapped[int | None] = mapped_column(ForeignKey("lessons.id", ondelete="CASCADE"), index=True, nullable=True)
    mode: Mapped[str] = mapped_column(String(16))  # test | mistakes | full | timed
    # Задания попытки в порядке показа: состав не меняется, даже если контент правят во время прохождения.
    exercise_ids: Mapped[list] = mapped_column(JsonType)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    deadline: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)  # только timed
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    correct: Mapped[int] = mapped_column(Integer, default=0)
    total: Mapped[int] = mapped_column(Integer, default=0)
    score: Mapped[int] = mapped_column(Integer, default=0)  # процент верных
    passed: Mapped[bool] = mapped_column(Boolean, default=False)
    in_time: Mapped[bool | None] = mapped_column(Boolean, nullable=True)  # только timed: завершён до истечения таймера
    xp: Mapped[int] = mapped_column(Integer, default=0)

    answers: Mapped[list["ExamAnswer"]] = relationship(back_populates="attempt", cascade="all, delete-orphan")


class ExamAnswer(Base):
    __tablename__ = "exam_answers"
    __table_args__ = (UniqueConstraint("attempt_id", "exercise_id", name="exam_answers_attempt_id_exercise_id_key"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    attempt_id: Mapped[int] = mapped_column(ForeignKey("exam_attempts.id", ondelete="CASCADE"), index=True)
    exercise_id: Mapped[int | None] = mapped_column(ForeignKey("exercises.id", ondelete="SET NULL"), nullable=True)
    is_correct: Mapped[bool] = mapped_column(Boolean)
    answer: Mapped[dict] = mapped_column(JsonType)
    answered_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    attempt: Mapped[ExamAttempt] = relationship(back_populates="answers")
