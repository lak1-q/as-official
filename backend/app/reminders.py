"""Напоминания по e-mail: раз в минуту ищем тех, кому пора напомнить об уроке."""
import asyncio
import logging
import smtplib
from datetime import time
from email.message import EmailMessage

from sqlalchemy import select

from .config import settings
from .db import SessionLocal
from .models import DailyActivity, User
from .services import user_now

log = logging.getLogger("reminders")


def send_email(to: str, subject: str, body: str) -> None:
    if not settings.smtp_host:
        log.info("[напоминание, SMTP не настроен] %s: %s", to, subject)
        return
    msg = EmailMessage()
    msg["From"], msg["To"], msg["Subject"] = settings.smtp_from, to, subject
    msg.set_content(body)
    with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=15) as smtp:
        smtp.starttls()
        if settings.smtp_user:
            smtp.login(settings.smtp_user, settings.smtp_password or "")
        smtp.send_message(msg)


def _due(user: User) -> bool:
    now = user_now(user)
    hour, minute = (int(x) for x in user.reminder_time.split(":"))
    return user.last_reminder_date != now.date() and now.time() >= time(hour, minute)


def process_reminders() -> int:
    """Отправляет напоминания тем, кто сегодня ещё не занимался. Возвращает число отправленных."""
    sent = 0
    with SessionLocal() as db:
        users = db.scalars(select(User).where(User.reminder_enabled.is_(True))).all()
        for user in users:
            if not _due(user):
                continue
            today = user_now(user).date()
            row = db.get(DailyActivity, (user.id, today))
            if row is None or row.xp == 0:
                try:
                    send_email(
                        user.email,
                        "Время для урока по АСУТП",
                        "Сегодня вы ещё не занимались. Один короткий урок сохранит вашу серию дней.",
                    )
                    sent += 1
                except Exception:  # noqa: BLE001 — сбой почты не должен ронять фоновую задачу
                    log.exception("Не удалось отправить напоминание %s", user.email)
                    continue
            user.last_reminder_date = today
        db.commit()
    return sent


async def reminder_loop() -> None:
    while True:
        try:
            await asyncio.to_thread(process_reminders)
        except Exception:  # noqa: BLE001
            log.exception("Ошибка в цикле напоминаний")
        await asyncio.sleep(60)
