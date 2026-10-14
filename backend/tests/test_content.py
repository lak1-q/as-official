"""Проверка учебного контента: структура, объём и покрытие типов заданий."""
from collections import Counter

from sqlalchemy import select

from app.exercises import EXERCISE_TYPES, validate_exercise
from app.models import Exercise, Lesson, Section


def test_course_matches_mvp_scope(seeded):
    sections = seeded.scalars(select(Section).order_by(Section.number)).all()
    assert [s.number for s in sections] == [1, 2, 3, 4, 5, 6]
    for section in sections:
        assert len(section.lessons) == 3, f"в разделе {section.number} должно быть 3 урока"
    lessons = seeded.scalars(select(Lesson)).all()
    assert len(lessons) == 18
    for lesson in lessons:
        assert 8 <= len(lesson.exercises) <= 12, f"урок {lesson.title}: {len(lesson.exercises)} заданий"
        assert lesson.status == "published"


def test_all_exercise_types_are_used(seeded):
    types = Counter(e.type for e in seeded.scalars(select(Exercise)).all())
    assert set(types) == set(EXERCISE_TYPES)


def test_every_exercise_is_valid(seeded):
    for e in seeded.scalars(select(Exercise)).all():
        validate_exercise(e.type, e.payload, e.answer)
        assert e.explanation.strip(), f"у задания {e.id} нет объяснения"


def test_prompts_are_unique_within_lesson(seeded):
    for lesson in seeded.scalars(select(Lesson)).all():
        prompts = [e.payload["prompt"] for e in lesson.exercises]
        assert len(prompts) == len(set(prompts)), f"повторяются вопросы в уроке {lesson.title}"


def test_import_is_idempotent_and_versions_lessons(seeded):
    import json
    from app.cli import CONTENT_DIR
    from app.importer import import_content

    sections = [json.loads(p.read_text(encoding="utf-8")) for p in sorted(CONTENT_DIR.glob("*.json"))]
    before = {l.id: l.version for l in seeded.scalars(select(Lesson)).all()}
    import_content(seeded, sections)  # повторная загрузка тех же данных
    after = {l.id: l.version for l in seeded.scalars(select(Lesson)).all()}
    assert before == after, "повторный импорт без изменений не должен увеличивать версии"

    sections[0]["lessons"][0]["exercises"][0]["explanation"] = "Новое объяснение"
    import_content(seeded, sections)
    first = seeded.scalar(select(Lesson).join(Section).where(Section.number == 1, Lesson.number == 1))
    assert first.version == before[first.id] + 1
