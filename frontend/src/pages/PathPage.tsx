import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, ApiError } from "../api";
import type { Course, CourseLesson } from "../types";
import { pluralDays } from "./LessonPage";

// Горизонтальные смещения узлов дают «извилистую» тропу, как в Duolingo.
const OFFSETS = [0, 36, 56, 36, 0, -36, -56, -36];

export default function PathPage() {
  const navigate = useNavigate();
  const [course, setCourse] = useState<Course | null>(null);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<CourseLesson | null>(null);

  useEffect(() => {
    api<Course>("/course")
      .then(setCourse)
      .catch((e) => setError(e instanceof ApiError ? e.message : "Не удалось загрузить курс"));
  }, []);

  // Возвращаясь на путь, сразу показываем текущий урок, а не начало курса.
  useEffect(() => {
    if (course) document.querySelector(".node-current")?.scrollIntoView({ block: "center" });
  }, [course]);

  if (error) return <p className="error">{error}</p>;
  if (!course) return <div className="center-screen">Загрузка…</div>;

  const { today } = course;
  const percent = Math.min(100, Math.round((today.minutes / today.goal_minutes) * 100));
  let nodeIndex = 0;

  return (
    <div className={`path${selected ? " has-sheet" : ""}`}>
      <header className="stats-bar">
        <div className="chip streak" title="Серия дней" data-testid="streak">
          🔥 <strong>{course.streak}</strong> <span>{pluralDays(course.streak)}</span>
        </div>
        <div className="chip" title="Пройдено уроков">
          📘 <strong>{course.lessons_completed}</strong>/{course.lessons_total}
        </div>
        <div className="chip goal-chip" title="Цель на день">
          <div className="goal-chip-head">
            <span>Цель дня</span>
            <span>
              {today.goal_reached ? "✓ " : ""}
              {Math.round(today.minutes * 10) / 10}/{today.goal_minutes} мин
            </span>
          </div>
          <div className="bar small">
            <div className="bar-fill" style={{ width: `${percent}%` }} />
          </div>
        </div>
      </header>

      {course.sections.length === 0 && <p className="muted">Пока нет опубликованных уроков.</p>}

      {course.sections.map((section) => (
        <section key={section.id} className="path-section">
          <div className="section-banner">
            <div className="section-number">Раздел {section.number}</div>
            <h2>{section.title}</h2>
          </div>
          <div className="path-nodes">
            {section.lessons.map((lesson) => {
              const offset = OFFSETS[nodeIndex++ % OFFSETS.length];
              const isOpen = selected?.id === lesson.id;
              return (
                <div key={lesson.id} className="node-wrap" style={{ transform: `translateX(${offset}px)` }}>
                  <button
                    className={`node node-${lesson.state} ${lesson.id === course.current_lesson_id ? "node-current" : ""}`}
                    data-lesson-id={lesson.id}
                    data-state={lesson.state}
                    aria-label={`Урок ${lesson.number}: ${lesson.title}`}
                    aria-expanded={isOpen}
                    onClick={() => setSelected(isOpen ? null : lesson)}
                  >
                    {lesson.state === "completed" ? "✓" : lesson.state === "locked" ? "🔒" : "★"}
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      ))}
      {selected && (
        <div className="sheet" role="dialog" aria-label={selected.title}>
          <div className="sheet-inner">
            <div className="sheet-head">
              <div>
                <div className="popover-title">{selected.title}</div>
                <div className="popover-meta">{selected.exercise_count} заданий</div>
              </div>
              <button className="icon-btn" aria-label="Закрыть" onClick={() => setSelected(null)}>
                ✕
              </button>
            </div>
            {selected.state === "locked" ? (
              <p className="muted">Сначала пройдите предыдущие уроки.</p>
            ) : (
              <button className="btn btn-primary btn-wide" onClick={() => navigate(`/lesson/${selected.id}`)}>
                {selected.state === "completed" ? "Повторить" : "Начать"}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
