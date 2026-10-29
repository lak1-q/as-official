"""Проверка учебного контента: структура, объём и покрытие типов заданий."""
from collections import Counter

from sqlalchemy import select

from app.exercises import EXERCISE_TYPES, validate_exercise
from app.models import Course, Exercise, Lesson, Section


# slug курса → (число разделов, уроков в разделе, допустимое число заданий в уроке)
COURSES = {
    "asutp": (6, 3, range(8, 13)),
    "tau": (4, 3, range(8, 13)),
    "circuits": (3, 3, range(8, 13)),
    "python": (10, 2, range(5, 9)),
}


def test_courses_match_scope(seeded):
    # Экзаменационные курсы (kind=exam) проверяются в test_exams.py.
    courses = {c.slug: c for c in seeded.scalars(select(Course).where(Course.kind == "course").order_by(Course.number)).all()}
    assert list(courses) == list(COURSES)
    for slug, (section_count, lesson_count, exercise_range) in COURSES.items():
        course = courses[slug]
        assert course.status == "published" and course.description
        assert [s.number for s in course.sections] == list(range(1, section_count + 1))
        for section in course.sections:
            assert len(section.lessons) == lesson_count, f"{slug}: в разделе {section.number} должно быть {lesson_count} урока"
            for lesson in section.lessons:
                assert len(lesson.exercises) in exercise_range, f"{slug}, урок {lesson.title}: {len(lesson.exercises)} заданий"
                assert lesson.status == "published"


def _python_exercises(db, type_):
    stmt = select(Exercise).join(Lesson).join(Section).join(Course).where(Course.slug == "python", Exercise.type == type_)
    return db.scalars(stmt).all()


def test_python_reference_solutions_pass_and_starters_do_not(seeded):
    """Эталон каждой задачи проходит все тесты в песочнице, а стартовый код — нет."""
    from app.code_grading import grade

    tasks = _python_exercises(seeded, "code")
    assert len(tasks) >= 30
    for task in tasks:
        result = grade(task.payload, task.answer, task.answer["solution"])
        assert result["passed"], f"{task.payload['prompt']}: {result}"
        assert not grade(task.payload, task.answer, task.payload["starter"])["passed"], task.payload["prompt"]


def test_python_predicted_outputs_match_real_run(seeded):
    from app import sandbox
    from app.code_grading import normalize_output

    for task in _python_exercises(seeded, "predict"):
        run = sandbox.run({"main.py": task.payload["code"]})
        assert normalize_output(run.stdout) == normalize_output(task.answer["output"]), task.payload["prompt"]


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
    from app.cli import CONTENT_DIR
    from app.importer import import_content, read_content_dir

    content = read_content_dir(CONTENT_DIR)
    sections = content["courses"][0]["sections"]
    before = {l.id: l.version for l in seeded.scalars(select(Lesson)).all()}
    import_content(seeded, content)  # повторная загрузка тех же данных
    after = {l.id: l.version for l in seeded.scalars(select(Lesson)).all()}
    assert before == after, "повторный импорт без изменений не должен увеличивать версии"

    sections[0]["lessons"][0]["exercises"][0]["explanation"] = "Новое объяснение"
    import_content(seeded, content)
    first = seeded.scalar(select(Lesson).join(Section).where(Section.number == 1, Lesson.number == 1))
    assert first.version == before[first.id] + 1


def test_seed_adds_missing_courses_without_overwriting(seeded):
    from app.cli import seed

    tau = seeded.scalar(select(Course).where(Course.slug == "tau"))
    seeded.delete(tau)
    lesson = seeded.scalar(select(Lesson).join(Section).join(Course).where(Course.slug == "asutp").order_by(Lesson.id))
    lesson.title = "Правка из админки"
    seeded.commit()

    assert seed(force=False) == 0
    seeded.expire_all()
    assert seeded.scalar(select(Course).where(Course.slug == "tau")) is not None, "новый курс из файлов догружается"
    assert seeded.get(Lesson, lesson.id).title == "Правка из админки", "существующие курсы без --force не меняются"
