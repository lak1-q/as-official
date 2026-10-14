import { useState, type FormEvent } from "react";
import { useAuth } from "../auth";
import { ApiError } from "../api";

const GOALS = [5, 10, 15];

export default function AuthPage() {
  const { login, register } = useAuth();
  const [mode, setMode] = useState<"login" | "register">("register");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [goal, setGoal] = useState(10);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (mode === "login") await login(email, password);
      else await register(email, password, goal);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Не удалось выполнить запрос");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth">
      <div className="auth-card">
        <div className="auth-logo" aria-hidden>
          ⚡
        </div>
        <h1>АСУТП за 5 минут в день</h1>
        <p className="muted">Короткие интерактивные уроки: от датчиков до ПЛК и SCADA.</p>

        <div className="tabs" role="tablist">
          <button role="tab" aria-selected={mode === "register"} className={mode === "register" ? "tab active" : "tab"} onClick={() => setMode("register")}>
            Регистрация
          </button>
          <button role="tab" aria-selected={mode === "login"} className={mode === "login" ? "tab active" : "tab"} onClick={() => setMode("login")}>
            Вход
          </button>
        </div>

        <form onSubmit={submit} className="stack">
          <label className="field">
            <span>E-mail</span>
            <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
          </label>
          <label className="field">
            <span>Пароль</span>
            <input
              type="password"
              required
              minLength={mode === "register" ? 8 : 1}
              autoComplete={mode === "login" ? "current-password" : "new-password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={mode === "register" ? "Не короче 8 символов" : ""}
            />
          </label>

          {mode === "register" && (
            <fieldset className="field">
              <legend>Цель на день</legend>
              <div className="segmented">
                {GOALS.map((g) => (
                  <button type="button" key={g} className={`segment ${goal === g ? "active" : ""}`} aria-pressed={goal === g} onClick={() => setGoal(g)}>
                    {g} мин
                  </button>
                ))}
              </div>
            </fieldset>
          )}

          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <button className="btn btn-primary btn-wide" disabled={busy}>
            {mode === "login" ? "Войти" : "Начать обучение"}
          </button>
        </form>
      </div>
    </div>
  );
}
