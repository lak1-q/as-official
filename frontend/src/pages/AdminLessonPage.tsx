import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, ApiError } from "../api";
import type { AdminExercise, AdminLessonFull, Exercise } from "../types";

type Type = Exercise["type"];

const TYPE_LABEL: Record<Type, string> = {
  choice: "Выбор ответа",
  matching: "Сопоставление",
  ordering: "По порядку",
  build_scheme: "Сборка схемы",
  find_error: "Найди ошибку",
};

const SCHEME = {
  rung: ["stop", { parallel: [["start"], ["hold"]] }, "coil"],
  slots: { stop: "Кнопка «Стоп»", start: "Кнопка «Пуск»", hold: "Контакт KM", coil: "Катушка KM" },
  elements: [
    { id: "no", symbol: "no", label: "Замыкающий контакт (НО)" },
    { id: "nc", symbol: "nc", label: "Размыкающий контакт (НЗ)" },
    { id: "coil", symbol: "coil", label: "Катушка" },
  ],
};

/** Шаблоны помогают начать: в них видна структура payload и answer каждого типа. */
const TEMPLATES: Record<Type, { payload: unknown; answer: unknown }> = {
  choice: { payload: { prompt: "Вопрос?", options: ["Вариант 1", "Вариант 2", "Вариант 3"] }, answer: { correct: 0 } },
  matching: {
    payload: { prompt: "Сопоставьте пары.", left: ["A", "B"], right: ["1", "2"] },
    answer: { pairs: { A: "1", B: "2" } },
  },
  ordering: {
    payload: { prompt: "Расставьте по порядку.", items: ["Первый шаг", "Второй шаг", "Третий шаг"] },
    answer: { order: ["Первый шаг", "Второй шаг", "Третий шаг"] },
  },
  build_scheme: { payload: { prompt: "Соберите схему пуска с самоблокировкой.", ...SCHEME }, answer: { slots: { stop: "nc", start: "no", hold: "no", coil: "coil" } } },
  find_error: {
    payload: { prompt: "Найдите ошибку.", items: [{ id: "a", text: "Верное утверждение" }, { id: "b", text: "Ошибочное утверждение" }] },
    answer: { target: "b" },
  },
};

type Draft = { id: number | null; type: Type; position: string; payload: string; answer: string; explanation: string };

const pretty = (value: unknown) => JSON.stringify(value, null, 2);

function emptyDraft(type: Type = "choice"): Draft {
  return { id: null, type, position: "", payload: pretty(TEMPLATES[type].payload), answer: pretty(TEMPLATES[type].answer), explanation: "" };
}

export default function AdminLessonPage() {
  const { id } = useParams();
  const [lesson, setLesson] = useState<AdminLessonFull | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => setLesson(await api<AdminLessonFull>(`/admin/lessons/${id}`)), [id]);
  useEffect(() => {
    load().catch((e) => setError(e instanceof ApiError ? e.message : "Не удалось загрузить урок"));
  }, [load]);

  const edit = (exercise: AdminExercise) =>
    setDraft({
      id: exercise.id,
      type: exercise.type,
      position: String(exercise.position + 1),
      payload: pretty(exercise.payload),
      answer: pretty(exercise.answer),
      explanation: exercise.explanation,
    });

  const save = async () => {
    if (!draft) return;
    setError("");
    let payload: unknown;
    let answer: unknown;
    try {
      payload = JSON.parse(draft.payload);
      answer = JSON.parse(draft.answer);
    } catch {
      setError("Условие и ответ должны быть корректным JSON");
      return;
    }
    const body = {
      type: draft.type,
      payload,
      answer,
      explanation: draft.explanation,
      position: draft.position ? Number(draft.position) - 1 : undefined,
    };
    try {
      if (draft.id === null) await api(`/admin/lessons/${id}/exercises`, { method: "POST", body });
      else await api(`/admin/exercises/${draft.id}`, { method: "PUT", body });
      setDraft(null);
      await load();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Не удалось сохранить задание");
    }
  };

  const remove = async (exercise: AdminExercise) => {
    if (!window.confirm("Удалить задание? История ответов сохранится.")) return;
    try {
      await api(`/admin/exercises/${exercise.id}`, { method: "DELETE" });
      await load();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Не удалось удалить задание");
    }
  };

  if (!lesson) return error ? <p className="error">{error}</p> : <div className="center-screen">Загрузка…</div>;

  return (
    <div className="page">
      <p>
        <Link className="link" to="/admin">
          ← Все уроки
        </Link>
      </p>
      <h1>{lesson.title}</h1>
      <p className="muted">
        Статус: {lesson.status} · версия {lesson.version}. Правка опубликованного урока увеличивает версию.
      </p>

      <table className="table">
        <thead>
          <tr>
            <th>№</th>
            <th>Тип</th>
            <th>Вопрос</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {lesson.exercises.map((exercise) => (
            <tr key={exercise.id}>
              <td>{exercise.position + 1}</td>
              <td>{TYPE_LABEL[exercise.type]}</td>
              <td>{String(exercise.payload.prompt ?? "")}</td>
              <td className="actions">
                <button className="link" onClick={() => edit(exercise)}>
                  Изменить
                </button>
                <button className="link danger" onClick={() => void remove(exercise)}>
                  Удалить
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {!draft && (
        <button className="btn btn-primary" onClick={() => setDraft(emptyDraft())}>
          Добавить задание
        </button>
      )}

      {draft && (
        <form className="editor stack" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <h2>{draft.id === null ? "Новое задание" : "Изменение задания"}</h2>
          <div className="inline-form">
            <label className="field">
              <span>Тип</span>
              <select
                value={draft.type}
                onChange={(e) => {
                  const type = e.target.value as Type;
                  // Для нового задания подставляем шаблон нового типа
                  setDraft(draft.id === null ? { ...emptyDraft(type), position: draft.position, explanation: draft.explanation } : { ...draft, type });
                }}
              >
                {Object.entries(TYPE_LABEL).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Позиция</span>
              <input type="number" min={1} value={draft.position} placeholder="в конец" onChange={(e) => setDraft({ ...draft, position: e.target.value })} />
            </label>
          </div>
          <label className="field">
            <span>Условие (JSON)</span>
            <textarea rows={10} spellCheck={false} value={draft.payload} onChange={(e) => setDraft({ ...draft, payload: e.target.value })} />
          </label>
          <label className="field">
            <span>Правильный ответ (JSON)</span>
            <textarea rows={4} spellCheck={false} value={draft.answer} onChange={(e) => setDraft({ ...draft, answer: e.target.value })} />
          </label>
          <label className="field">
            <span>Объяснение после ответа</span>
            <textarea rows={2} value={draft.explanation} onChange={(e) => setDraft({ ...draft, explanation: e.target.value })} />
          </label>
          {error && <p className="error" role="alert">{error}</p>}
          <div className="toolbar">
            <button className="btn btn-primary">Сохранить</button>
            <button type="button" className="btn btn-ghost" onClick={() => { setDraft(null); setError(""); }}>
              Отмена
            </button>
          </div>
        </form>
      )}
      {!draft && error && <p className="error">{error}</p>}
    </div>
  );
}
