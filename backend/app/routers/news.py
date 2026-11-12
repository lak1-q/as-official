from fastapi import APIRouter, Depends, HTTPException, Query
from typing import Literal
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from ..db import get_db
from ..deps import require_admin
from ..models import NewsPost, utcnow
from ..news import import_news

router = APIRouter(prefix="/api", tags=["news"])
Channel = Literal["sandbox_ru", "asutp_best", "club_automate"]


def serialize(post):
    return {"id": post.id, "channel": post.channel, "text": post.text, "source_url": post.source_url,
            "source_date": post.source_date, "published_at": post.published_at}


@router.get("/news")
def feed(channel: Channel = "sandbox_ru", offset: int = Query(0, ge=0), limit: int = Query(20, ge=1, le=100), db: Session = Depends(get_db)):
    return [serialize(p) for p in db.scalars(select(NewsPost).where(NewsPost.status == "published", NewsPost.channel == channel)
            .order_by(NewsPost.published_at.desc(), NewsPost.id.desc()).offset(offset).limit(limit))]


@router.get("/admin/news", dependencies=[Depends(require_admin)])
def pending(channel: Channel = "sandbox_ru", offset: int = Query(0, ge=0), limit: int = Query(20, ge=1, le=100), db: Session = Depends(get_db)):
    return [serialize(p) for p in db.scalars(select(NewsPost).where(NewsPost.status == "pending", NewsPost.channel == channel)
            .order_by(NewsPost.source_id.desc()).offset(offset).limit(limit))]


@router.post("/admin/news/import", dependencies=[Depends(require_admin)])
def refresh(channel: Channel = "sandbox_ru"):
    try:
        return import_news(channel)
    except Exception as exc:
        import logging
        logging.getLogger(__name__).exception("News import failed")
        raise HTTPException(502, "Не удалось получить новости из Telegram. Попробуйте позже.") from exc


def moderate(db, post_id, status):
    result = db.execute(update(NewsPost).where(NewsPost.id == post_id, NewsPost.status == "pending")
                        .values(status=status, published_at=utcnow() if status == "published" else None))
    if not result.rowcount:
        raise HTTPException(409, "Новость уже обработана или не найдена")
    db.commit()
    return {"status": status}


@router.post("/admin/news/{post_id}/publish", dependencies=[Depends(require_admin)])
def publish(post_id: int, db: Session = Depends(get_db)):
    return moderate(db, post_id, "published")


@router.delete("/admin/news/{post_id}", dependencies=[Depends(require_admin)])
def reject(post_id: int, db: Session = Depends(get_db)):
    # Keep source_id as a tombstone so a deleted post never returns on import.
    return moderate(db, post_id, "deleted")
