import { useState } from "react";
import { api, ApiError } from "../api";
import { useAuth } from "../auth";
import type { User } from "../types";

const GOALS = [5, 10, 15];

export default function SettingsPage() {
  const { user, setUser, logout } = useAuth();
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  if (!user) return null;

  const save = async (patch: Partial<Pick<User, "daily_goal_minutes" | "reminder_enabled" | "reminder_time" | "timezone">>) => {
    setError("");
    try {
      setUser(await api<User>("/me", { method: "PATCH", body: patch }));
      setMessage("Сохранено");
      window.setTimeout(() => setMessage(""), 1500);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Не удалось сохранить");
    }
  };

  const browserZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

  return (
    <div className="page narrow">
      <h1>Настройки</h1>
      <p className="muted">{user.email}</p>

      <section className="setting">
        <h2>Цель на день</h2>
        <div className="segmented">
          {GOALS.map((g) => (
            <button key={g} className={`segment ${user.daily_goal_minutes === g ? "active" : ""}`} aria-pressed={user.daily_goal_minutes === g} onClick={() => void save({ daily_goal_minutes: g })}>
              {g} мин
            </button>
          ))}
        </div>
      </section>

      <section className="setting">
        <h2>Напоминания по e-mail</h2>
        <label className="switch">
          <input type="checkbox" checked={user.reminder_enabled} onChange={(e) => void save({ reminder_enabled: e.target.checked })} />
          <span>Напоминать, если сегодня не было занятий</span>
        </label>
        <label className="field">
          <span>Время напоминания</span>
          <input type="time" value={user.reminder_time} disabled={!user.reminder_enabled} onChange={(e) => e.target.value && void save({ reminder_time: e.target.value })} />
        </label>
        <p className="muted small-text">
          Часовой пояс: {user.timezone}
          {browserZone && browserZone !== user.timezone && (
            <>
              {" "}
              <button className="link" onClick={() => void save({ timezone: browserZone })}>
                Использовать {browserZone}
              </button>
            </>
          )}
        </p>
      </section>

      {message && <p className="ok-text" role="status">{message}</p>}
      {error && <p className="error">{error}</p>}

      <button className="btn btn-ghost btn-wide" onClick={logout}>
        Выйти из аккаунта
      </button>
    </div>
  );
}
