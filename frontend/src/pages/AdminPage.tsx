import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api, ApiError, tokenStore } from "../api";
import type { AdminLesson, AdminSection, Metrics } from "../types";

const STATUS_LABEL: Record<AdminLesson["status"], string> = { draft: "Черновик", published: "Опубликован", archived: "В архиве" };

function useAsyncError() {
  const [error, setError] = useState("");
  const run = async (action: () => Promise<unknown>) => {
    setError("");
    try {
      await action();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Ошибка");
    }
  };
  return { error, run, setError };
}

function Content() {
  const [sections, setSections] = useState<AdminSection[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [note, setNote] = useState("");
  const { error, run } = useAsyncError();

  const load = useCallback(() => api<{ sections: AdminSection[] }>("/admin/content").then((d) => setSections(d.sections)).finally(() => setLoaded(true)), []);
  useEffect(() => {
    void run(load);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load]);

  const addSection = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const el = event.currentTarget;
    void run(async () => {
      await api("/admin/sections", { method: "POST", body: { number: Number(form.get("number")), title: String(form.get("title")) } });
      el.reset();
      await load();
    });
  };

  const addLesson = (event: FormEvent<HTMLFormElement>, sectionId: number) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const el = event.currentTarget;
    void run(async () => {
      await api(`/admin/sections/${sectionId}/lessons`, { method: "POST", body: { number: Number(form.get("number")), title: String(form.get("title")) } });
      el.reset();
      await load();
    });
  };

  const setStatus = (lesson: AdminLesson, status: string) =>
    run(async () => {
      await api(`/admin/lessons/${lesson.id}`, { method: "PUT", body: { status } });
      await load();
    });

  const remove = (lesson: AdminLesson) => {
    if (!window.confirm(`Удалить урок «${lesson.title}» вместе с заданиями и историей попыток?`)) return;
    void run(async () => {
      await api(`/admin/lessons/${lesson.id}`, { method: "DELETE" });
      await load();
    });
  };

  const onImport = (file: File | undefined) => {
    if (!file) return;
    void run(async () => {
      const data = JSON.parse(await file.text());
      const stats = await api<{ sections: number; lessons: number; exercises: number }>("/admin/import", { method: "POST", body: data });
      setNote(`Загружено: разделов ${stats.sections}, уроков ${stats.lessons}, заданий ${stats.exercises}`);
      await load();
    });
  };

  const onExport = () =>
    run(async () => {
      const response = await fetch("/api/admin/export", { headers: { Authorization: `Bearer ${tokenStore.get()}` } });
      if (!response.ok) throw new ApiError(response.status, "Не удалось выгрузить контент");
      const url = URL.createObjectURL(await response.blob());
      const link = Object.assign(document.createElement("a"), { href: url, download: "course.json" });
      link.click();
      URL.revokeObjectURL(url);
    });

  return (
    <div>
      {error && <p className="error" role="alert">{error}</p>}
      {note && <p className="ok-text">{note}</p>}

      <div className="toolbar">
        <label className="btn btn-ghost file-btn">
          Загрузить JSON
          <input type="file" accept="application/json,.json" hidden onChange={(e) => { onImport(e.target.files?.[0]); e.target.value = ""; }} />
        </label>
        <button className="btn btn-ghost" onClick={() => void onExport()}>
          Выгрузить JSON
        </button>
      </div>

      {!loaded && <p className="muted">Загрузка…</p>}
      {sections.map((section) => (
        <section key={section.id} className="admin-section">
          <h2>
            {section.number}. {section.title}
          </h2>
          <table className="table">
            <thead>
              <tr>
                <th>№</th>
                <th>Урок</th>
                <th>Статус</th>
                <th>Заданий</th>
                <th>Версия</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {section.lessons.map((lesson) => (
                <tr key={lesson.id}>
                  <td>{lesson.number}</td>
                  <td>{lesson.title}</td>
                  <td>
                    <select value={lesson.status} aria-label={`Статус урока ${lesson.title}`} onChange={(e) => void setStatus(lesson, e.target.value)}>
                      {Object.entries(STATUS_LABEL).map(([value, label]) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>{lesson.exercise_count}</td>
                  <td>{lesson.version}</td>
                  <td className="actions">
                    <Link className="link" to={`/admin/lessons/${lesson.id}`}>
                      Задания
                    </Link>
                    <button className="link danger" onClick={() => remove(lesson)}>
                      Удалить
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <form className="inline-form" onSubmit={(e) => addLesson(e, section.id)}>
            <input name="number" type="number" min={1} required placeholder="№" aria-label="Номер урока" />
            <input name="title" required placeholder="Название нового урока" aria-label="Название урока" />
            <button className="btn btn-ghost">Добавить урок</button>
          </form>
        </section>
      ))}

      <h2>Новый раздел</h2>
      <form className="inline-form" onSubmit={addSection}>
        <input name="number" type="number" min={1} required placeholder="№" aria-label="Номер раздела" />
        <input name="title" required placeholder="Название раздела" aria-label="Название раздела" />
        <button className="btn btn-ghost">Добавить раздел</button>
      </form>
    </div>
  );
}

function Target({ label, value, target, unit = "%" }: { label: string; value: number | null; target: number; unit?: string }) {
  const reached = value !== null && value >= target;
  return (
    <div className="card">
      <div className="card-value">{value === null ? "—" : `${value}${unit}`}</div>
      <div className="card-label">{label}</div>
      <div className={`card-target ${value === null ? "" : reached ? "ok-text" : "warn-text"}`}>
        ориентир: от {target}{unit} {value === null ? "" : reached ? "✓" : "✗"}
      </div>
    </div>
  );
}

function MetricsTab() {
  const [metrics, setMetrics] = useState<Metrics | null>(null);
  const { error, run } = useAsyncError();
  useEffect(() => {
    void run(async () => setMetrics(await api<Metrics>("/admin/metrics")));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (error) return <p className="error">{error}</p>;
  if (!metrics) return <p className="muted">Загрузка…</p>;

  return (
    <div>
      <p className="muted">Пользователей: {metrics.users}. Ориентиры — из плана пилота.</p>
      <div className="cards">
        <Target label="Первый урок" value={metrics.first_lesson_completion.rate} target={70} />
        <Target label="Удержание D1" value={metrics.retention_d1.rate} target={35} />
        <Target label="Удержание D7" value={metrics.retention_d7.rate} target={15} />
        <Target label="Завершение уроков" value={metrics.attempts.completion_rate} target={75} />
        <Target label="Средняя серия" value={metrics.avg_streak} target={3} unit=" дн." />
      </div>

      <h2>Точность заданий</h2>
      <p className="muted small-text">Отмечены задания с точностью вне 40–90% (при 5+ ответах): слишком сложные или ошибочные.</p>
      <table className="table">
        <thead>
          <tr>
            <th>Раздел</th>
            <th>Урок</th>
            <th>Задание</th>
            <th>Тип</th>
            <th>Ответов</th>
            <th>Точность</th>
          </tr>
        </thead>
        <tbody>
          {metrics.exercises.map((e) => (
            <tr key={e.exercise_id} className={e.flagged ? "flagged" : ""}>
              <td>{e.section}</td>
              <td>{e.lesson}</td>
              <td>{e.position}</td>
              <td>{e.type}</td>
              <td>{e.answered}</td>
              <td>{e.accuracy}%{e.flagged ? " ⚠" : ""}</td>
            </tr>
          ))}
          {metrics.exercises.length === 0 && (
            <tr>
              <td colSpan={6} className="muted">Пока нет ответов.</td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

export default function AdminPage() {
  const [tab, setTab] = useState<"content" | "metrics">("content");
  return (
    <div className="page">
      <h1>Админка</h1>
      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={tab === "content"} className={tab === "content" ? "tab active" : "tab"} onClick={() => setTab("content")}>
          Контент
        </button>
        <button role="tab" aria-selected={tab === "metrics"} className={tab === "metrics" ? "tab active" : "tab"} onClick={() => setTab("metrics")}>
          Метрики
        </button>
      </div>
      {tab === "content" ? <Content /> : <MetricsTab />}
    </div>
  );
}
