"""Загрузка и выгрузка контента (JSON). Источник правды — база; JSON нужен для начальной загрузки и резервных копий.

Форматы:
  {"courses": [{"slug", "number", "title", "description", "sections": [...]}, ...]} — курсы целиком;
  список разделов, {"sections": [...]} или один раздел — разделы одного курса (курс задаётся отдельно).

Папка контента: по подпапке на курс, в ней course.json (описание курса) и файлы разделов.
"""
import json
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import Session

from .exercises import ExerciseError, from_author
from .models import Course, Exercise, Lesson, Section


class ContentError(ValueError):
    pass


def read_content_dir(root: Path) -> dict:
    """Читает папку контента в формат {"courses": [...]}."""
    courses = []
    for course_dir in sorted(p for p in root.iterdir() if (p / "course.json").is_file()):
        course = json.loads((course_dir / "course.json").read_text(encoding="utf-8"))
        course["sections"] = [
            json.loads(p.read_text(encoding="utf-8"))
            for p in sorted(course_dir.glob("*.json"))
            if p.name != "course.json"
        ]
        courses.append(course)
    return {"courses": courses}


def _sections(data) -> list[dict]:
    if isinstance(data, list):
        return data
    if isinstance(data, dict) and "sections" in data:
        return data["sections"]
    if isinstance(data, dict) and "lessons" in data:
        return [data]
    raise ContentError("Ожидается {courses: [...]}, список разделов, объект {sections: [...]} или один раздел")


def import_content(db: Session, data, *, course: Course | None = None, publish: bool = True) -> dict:
    """Создаёт или обновляет курсы, разделы, уроки и задания по slug и номерам.

    Если урок уже существует, его задания обновляются по позиции, а версия урока растёт на 1
    (старые попытки пользователей остаются привязаны к прежней версии).
    """
    stats = {"courses": 0, "sections": 0, "lessons": 0, "exercises": 0}
    try:
        if isinstance(data, dict) and "courses" in data:
            for c in data["courses"]:
                target = _upsert_course(db, c, publish)
                _import_sections(db, target, c.get("sections", []), publish, stats)
                stats["courses"] += 1
        else:
            if course is None:
                raise ContentError("Разделы без курса: укажите, в какой курс их загрузить")
            _import_sections(db, course, _sections(data), publish, stats)
        db.commit()
    except (KeyError, TypeError) as exc:
        db.rollback()
        raise ContentError(f"Неверная структура контента: не хватает поля {exc}") from exc
    except ContentError:
        db.rollback()
        raise
    return stats


def _upsert_course(db: Session, c: dict, publish: bool) -> Course:
    course = db.scalar(select(Course).where(Course.slug == c["slug"]))
    if course is None:
        course = Course(slug=c["slug"], number=c["number"], title=c["title"], status="draft")
        db.add(course)
    course.number, course.title = c["number"], c["title"]
    course.description = c.get("description", "")
    course.kind = c.get("kind", "course")
    if publish:
        course.status = "published"
    db.flush()
    return course


def _import_sections(db: Session, course: Course, sections: list[dict], publish: bool, stats: dict) -> None:
    for s in sections:
        section = db.scalar(select(Section).where(Section.course_id == course.id, Section.number == s["number"]))
        if section is None:
            section = Section(course_id=course.id, number=s["number"], title=s["title"])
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


def export_content(db: Session) -> dict:
    courses = db.scalars(select(Course).order_by(Course.number)).all()
    return {
        "courses": [
            {
                "slug": c.slug,
                "number": c.number,
                "title": c.title,
                "description": c.description,
                "kind": c.kind,
                "status": c.status,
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
                    for s in c.sections
                ],
            }
            for c in courses
        ]
    }
