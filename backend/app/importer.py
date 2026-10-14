"""Загрузка и выгрузка контента (JSON). Источник правды — база; JSON нужен для начальной загрузки и резервных копий."""
from sqlalchemy import select
from sqlalchemy.orm import Session

from .exercises import ExerciseError, from_author
from .models import Exercise, Lesson, Section


class ContentError(ValueError):
    pass


def _sections(data) -> list[dict]:
    if isinstance(data, list):
        return data
    if isinstance(data, dict) and "sections" in data:
        return data["sections"]
    if isinstance(data, dict) and "lessons" in data:
        return [data]
    raise ContentError("Ожидается список разделов, объект {sections: [...]} или один раздел")


def import_content(db: Session, data, *, publish: bool = True) -> dict:
    """Создаёт или обновляет разделы, уроки и задания по номерам.

    Если урок уже существует, его задания заменяются целиком, а версия урока растёт на 1
    (старые попытки пользователей остаются привязаны к прежней версии).
    """
    stats = {"sections": 0, "lessons": 0, "exercises": 0}
    try:
        for s in _sections(data):
            section = db.scalar(select(Section).where(Section.number == s["number"]))
            if section is None:
                section = Section(number=s["number"], title=s["title"])
                db.add(section)
                db.flush()
            else:
                section.title = s["title"]
            stats["sections"] += 1

            for l in s.get("lessons", []):
                where = f"Раздел {s['number']}, урок {l['number']}"
                lesson = db.scalar(select(Lesson).where(Lesson.section_id == section.id, Lesson.number == l["number"]))
                if lesson is None:
                    lesson = Lesson(section_id=section.id, number=l["number"], title=l["title"], status="draft")
                    db.add(lesson)
                    db.flush()
                else:
                    lesson.title = l["title"]
                if publish:
                    lesson.status = "published"

                # Обновляем задания по позиции, чтобы сохранить их id и историю ответов.
                existing = list(lesson.exercises)
                changed = False
                parsed_list = []
                for position, raw in enumerate(l.get("exercises", [])):
                    try:
                        parsed_list.append(from_author(raw))
                    except ExerciseError as exc:
                        raise ContentError(f"{where}, задание {position + 1}: {exc}") from exc
                for position, parsed in enumerate(parsed_list):
                    if position < len(existing):
                        ex = existing[position]
                        if (ex.type, ex.payload, ex.answer, ex.explanation) != (
                            parsed["type"], parsed["payload"], parsed["answer"], parsed["explanation"]
                        ):
                            ex.type, ex.payload = parsed["type"], parsed["payload"]
                            ex.answer, ex.explanation = parsed["answer"], parsed["explanation"]
                            changed = True
                    else:
                        db.add(Exercise(lesson_id=lesson.id, position=position, **parsed))
                        changed = changed or bool(existing)
                for leftover in existing[len(parsed_list):]:
                    db.delete(leftover)
                    changed = True
                if changed:
                    lesson.version += 1
                stats["exercises"] += len(parsed_list)
                stats["lessons"] += 1
        db.commit()
    except (KeyError, TypeError) as exc:
        db.rollback()
        raise ContentError(f"Неверная структура контента: не хватает поля {exc}") from exc
    except ContentError:
        db.rollback()
        raise
    return stats


def export_content(db: Session) -> dict:
    sections = db.scalars(select(Section).order_by(Section.number)).all()
    return {
        "sections": [
            {
                "number": s.number,
                "title": s.title,
                "lessons": [
                    {
                        "number": l.number,
                        "title": l.title,
                        "status": l.status,
                        "version": l.version,
                        "exercises": [
                            {"type": e.type, "payload": e.payload, "answer": e.answer, "explanation": e.explanation}
                            for e in l.exercises
                        ],
                    }
                    for l in s.lessons
                ],
            }
            for s in sections
        ]
    }
