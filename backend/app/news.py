"""Import public posts into moderation; never publish automatically."""
import asyncio
import logging
from datetime import datetime

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from .db import SessionLocal
from .models import NewsPost
from .telegram_parser import fetch, parse_page

log = logging.getLogger(__name__)
CHANNELS = ("sandbox_ru", "asutp_best", "club_automate")


def import_news(channel="sandbox_ru"):
    if channel not in CHANNELS:
        raise ValueError("Unknown news channel")
    added = 0
    cursor = None
    # Bounded import: latest ~100 posts, including posts missed between polls.
    for _ in range(5):
        url = f"https://t.me/s/{channel}" + (f"?before={cursor}" if cursor else "")
        posts, before = parse_page(fetch(url), channel)
        if not posts:
            raise RuntimeError("Telegram не вернул публикации")
        with SessionLocal() as db:
            for post in posts:
                if db.scalar(select(NewsPost.id).where(NewsPost.channel == channel, NewsPost.source_id == post["id"])):
                    continue
                try:
                    with db.begin_nested():
                        db.add(NewsPost(channel=channel, source_id=post["id"], source_url=post["url"],
                                        text=post["text"], source_date=datetime.fromisoformat(post["date"]) if post["date"] else None))
                        db.flush()
                    added += 1
                except IntegrityError:
                    pass  # Another worker imported this post concurrently.
            db.commit()
        if before is None or (cursor is not None and before >= cursor):
            break
        cursor = before
        import time
        time.sleep(1.5)
    return {"added": added}


async def news_loop():
    while True:
        for channel in CHANNELS:
            try:
                await asyncio.to_thread(import_news, channel)
            except Exception:
                log.exception("Не удалось импортировать новости Telegram: %s", channel)
        await asyncio.sleep(3600)
