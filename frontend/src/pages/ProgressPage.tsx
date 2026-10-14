import { useEffect, useState } from "react";
import { api, ApiError } from "../api";
import type { Progress } from "../types";
import { pluralDays } from "./LessonPage";

const WEEKDAYS = ["Вс", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб"];

function weekday(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return WEEKDAYS[new Date(y, m - 1, d).getDay()];
}

export default function ProgressPage() {
  const [data, setData] = useState<Progress | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api<Progress>("/progress")
      .then(setData)
      .catch((e) => setError(e instanceof ApiError ? e.message : "Не удалось загрузить прогресс"));
  }, []);

  if (error) return <p className="error">{error}</p>;
  if (!data) return <div className="center-screen">Загрузка…</div>;

  const maxXp = Math.max(15, ...data.last_days.map((d) => d.xp));

  return (
    <div className="page">
      <h1>Прогресс</h1>

      <div className="cards">
        <div className="card">
          <div className="card-value">⚡ {data.total_xp}</div>
          <div className="card-label">всего XP</div>
        </div>
        <div className="card">
          <div className="card-value">🔥 {data.streak}</div>
          <div className="card-label">{pluralDays(data.streak)} подряд</div>
        </div>
        <div className="card">
          <div className="card-value">
            📘 {data.lessons_completed}/{data.lessons_total}
          </div>
          <div className="card-label">уроков пройдено</div>
        </div>
        <div className="card">
          <div className="card-value">
            ⏱ {Math.round(data.today.minutes * 10) / 10}/{data.today.goal_minutes}
          </div>
          <div className="card-label">минут сегодня</div>
        </div>
      </div>

      <h2>XP за 7 дней</h2>
      <div className="chart" role="img" aria-label="XP за последние 7 дней">
        {data.last_days.map((d) => (
          <div key={d.day} className="chart-col">
            <div className="chart-value">{d.xp || ""}</div>
            <div className="chart-bar-wrap">
              <div className={`chart-bar ${d.xp ? "" : "empty"}`} style={{ height: `${Math.max(4, (d.xp / maxXp) * 100)}%` }} />
            </div>
            <div className="chart-label">{weekday(d.day)}</div>
          </div>
        ))}
      </div>

      <h2>Точность по разделам</h2>
      <ul className="accuracy">
        {data.accuracy_by_section.map((s) => (
          <li key={s.section_id}>
            <div className="accuracy-head">
              <span>
                {s.number}. {s.title}
              </span>
              <strong>{s.accuracy === null ? "—" : `${s.accuracy}%`}</strong>
            </div>
            <div className="bar small">
              <div className={`bar-fill ${s.accuracy !== null && s.accuracy < 60 ? "warn" : ""}`} style={{ width: `${s.accuracy ?? 0}%` }} />
            </div>
            <div className="muted small-text">{s.answered ? `${s.correct} из ${s.answered} ответов верно` : "Пока нет ответов"}</div>
          </li>
        ))}
      </ul>
    </div>
  );
}
