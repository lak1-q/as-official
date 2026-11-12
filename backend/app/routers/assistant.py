"""ИИ-помощник и история, доступная только владельцу."""
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field, StringConstraints
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import ai_assistant
from ..config import settings
from ..db import get_db
from ..deps import get_current_user
from ..models import AiMaterial, User
from ..services import aware

router = APIRouter(prefix="/api/assistant", tags=["assistant"])


class TopicIn(BaseModel):
    topic: Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=1000)]


class QuizIn(BaseModel):
    answers: Annotated[list[Annotated[int, Field(strict=True, ge=0, le=3)]], Field(min_length=5, max_length=5)]


def _owned(db: Session, material_id: int, user: User) -> AiMaterial:
    material = db.scalar(select(AiMaterial).where(AiMaterial.id == material_id, AiMaterial.user_id == user.id))
    if material is None:
        raise HTTPException(404, "Материал не найден")
    return material


def _brief(material: AiMaterial) -> dict:
    return {"id": material.id, "topic": material.topic, "title": material.title,
            "created_at": aware(material.created_at).isoformat(),
            "completed": material.quiz_answers is not None}


def _view(material: AiMaterial) -> dict:
    questions = material.content["questions"]
    completed = material.quiz_answers is not None
    review = None
    if completed:
        review = {"answers": material.quiz_answers,
                  "correct": sum(answer == question["correct_index"]
                                 for answer, question in zip(material.quiz_answers, questions)),
                  "total": len(questions)}
    return {**_brief(material), "summary": material.content["summary"], "sources": material.sources,
            "questions": [{key: value for key, value in question.items()
                           if completed or key not in {"correct_index", "explanation"}} for question in questions],
            "review": review}


@router.get("/status")
def assistant_status(user: User = Depends(get_current_user)) -> dict:
    return {"configured": bool(settings.sharellm_api_key and settings.sharellm_model.strip())}


@router.get("/materials")
def history(before: int | None = Query(None, ge=1), db: Session = Depends(get_db),
            user: User = Depends(get_current_user)) -> dict:
    query = select(AiMaterial).where(AiMaterial.user_id == user.id)
    if before is not None:
        query = query.where(AiMaterial.id < before)
    rows = list(db.scalars(query.order_by(AiMaterial.id.desc()).limit(31)))
    return {"items": [_brief(row) for row in rows[:30]], "next_before": rows[29].id if len(rows) > 30 else None}


@router.post("/materials", status_code=201)
def create_material(body: TopicIn, db: Session = Depends(get_db), user: User = Depends(get_current_user)) -> dict:
    content, sources = ai_assistant.generate(db, body.topic)
    material = AiMaterial(user_id=user.id, topic=body.topic, title=content.title,
                          content=content.model_dump(), sources=sources)
    db.add(material)
    db.commit()
    return _view(material)


@router.get("/materials/{material_id}")
def get_material(material_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)) -> dict:
    return _view(_owned(db, material_id, user))


@router.post("/materials/{material_id}/quiz")
def grade_quiz(material_id: int, body: QuizIn, db: Session = Depends(get_db),
               user: User = Depends(get_current_user)) -> dict:
    material = _owned(db, material_id, user)
    material.quiz_answers = body.answers
    db.commit()
    return _view(material)
