import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { api, ApiError } from "../api";
import ExerciseView from "../exercises/ExerciseView";
import type { Answer, AnswerResult, CompleteResult, Exercise, StartedLesson } from "../types";

type QueueItem = { exercise: Exercise; round: number };
type Phase = "loading" | "play" | "failed" | "done" | "error";

export default function LessonPage() {
  const { id } = useParams();
  const navigate = useNavigate();

  const [phase, setPhase] = useState<Phase>("loading");
  const [error, setError] = useState("");
  const [session, setSession] = useState<StartedLesson | null>(null);
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [total, setTotal] = useState(0);
  const [solved, setSolved] = useState(0);
  const [hearts, setHearts] = useState(3);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [feedback, setFeedback] = useState<AnswerResult | null>(null);
  const [summary, setSummary] = useState<CompleteResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmExit, setConfirmExit] = useState(false);
  const startedFor = useRef<string | null>(null);

  const start = useCallback(async () => {
    setPhase("loading");
    try {
      const data = await api<StartedLesson>(`/lessons/${id}/start`, { method: "POST" });
      setSession(data);
      setQueue(data.lesson.exercises.map((exercise) => ({ exercise, round: 0 })));
      setTotal(data.lesson.exercises.length);
      setSolved(0);
      setHearts(data.max_mistakes);
      setAnswer(null);
      setFeedback(null);
      setPhase("play");
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Не удалось открыть урок");
      setPhase("error");
    }
  }, [id]);

  useEffect(() => {
    if (startedFor.current === id) return; // защита от двойного запуска в StrictMode
    startedFor.current = id ?? null;
    void start();
  }, [id, start]);

  const current = queue[0];

  const check = async () => {
    if (!session || !current || !answer || busy || feedback) return;
    setBusy(true);
    try {
      const result = await api<AnswerResult>(`/attempts/${session.attempt_id}/answer`, {
        method: "POST",
        body: { exercise_id: current.exercise.id, answer },
      });
      setFeedback(result);
      setHearts(result.hearts_left);
      if (result.correct) setSolved((n) => n + 1);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Не удалось проверить ответ");
    } finally {
      setBusy(false);
    }
  };

  const proceed = async () => {
    if (!session || !feedback || !current || busy) return;
    if (feedback.failed) {
      setPhase("failed");
      return;
    }
    // Неверно решённое задание возвращается в конец урока.
    const rest = queue.slice(1);
    if (!feedback.correct) rest.push({ exercise: current.exercise, round: current.round + 1 });
    setFeedback(null);
    setAnswer(null);
    setError("");
    if (rest.length > 0) {
      setQueue(rest);
      return;
    }
    setBusy(true);
    try {
      setSummary(await api<CompleteResult>(`/attempts/${session.attempt_id}/complete`, { method: "POST" }));
      setQueue([]);
      setPhase("done");
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Не удалось завершить урок");
      setPhase("error");
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Enter" || phase !== "play" || confirmExit) return;
      const target = event.target as HTMLElement;
      if (target.classList.contains("btn") || target.classList.contains("icon-btn")) return; // эти кнопки Enter нажимает сам
      event.preventDefault();
      if (feedback) void proceed();
      else void check();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (phase === "loading") return <div className="center-screen">Открываем урок…</div>;

  if (phase === "error")
    return (
      <div className="center-screen stack">
        <p>{error}</p>
        <button className="btn btn-primary" onClick={() => navigate("/")}>
          К пути курса
        </button>
      </div>
    );

  if (phase === "failed")
    return (
      <div className="lesson-end">
        <div className="end-emoji" aria-hidden>
          💔
        </div>
        <h1>Сердца закончились</h1>
        <p>Урок нужно пройти заново. Повторите материал и попробуйте ещё раз.</p>
        <div className="end-actions">
          <button className="btn btn-primary" onClick={() => void start()}>
            Попробовать заново
          </button>
          <button className="btn btn-ghost" onClick={() => navigate("/")}>
            К пути курса
          </button>
        </div>
      </div>
    );

  if (phase === "done" && summary) {
    const { today } = summary;
    const percent = Math.min(100, Math.round((today.minutes / today.goal_minutes) * 100));
    return (
      <div className="lesson-end" data-testid="lesson-done">
        <div className="end-emoji" aria-hidden>
          🎉
        </div>
        <h1>Урок пройден!</h1>
        <div className="end-stats">
          <div className="end-stat xp">
            <span className="end-stat-value">+{summary.xp}</span>
            <span>XP{summary.perfect ? " · без ошибок" : ""}</span>
          </div>
          <div className="end-stat streak">
            <span className="end-stat-value">🔥 {summary.streak}</span>
            <span>{pluralDays(summary.streak)} подряд</span>
          </div>
        </div>
        <div className="goal">
          <div className="goal-head">
            <span>Цель на день</span>
            <span>
              {Math.round(today.minutes * 10) / 10} / {today.goal_minutes} мин
            </span>
          </div>
          <div className="bar">
            <div className="bar-fill" style={{ width: `${percent}%` }} />
          </div>
          {today.goal_reached && <p className="goal-done">Цель на сегодня выполнена!</p>}
        </div>
        <div className="end-actions">
          <button className="btn btn-primary" onClick={() => navigate("/")}>
            Продолжить
          </button>
        </div>
      </div>
    );
  }

  if (!session || !current) return null;

  return (
    <div className="lesson">
      <header className="lesson-top">
        <button className="icon-btn" aria-label="Выйти из урока" onClick={() => setConfirmExit(true)}>
          ✕
        </button>
        <div className="bar lesson-bar" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={solved}>
          <div className="bar-fill" style={{ width: `${(solved / total) * 100}%` }} />
        </div>
        <div className="hearts" aria-label={`Сердец: ${hearts}`} data-hearts={hearts}>
          <span aria-hidden>❤️</span> {hearts}
        </div>
      </header>

      <main className="lesson-body">
        <ExerciseView
          key={`${current.exercise.id}-${current.round}`}
          exercise={current.exercise}
          locked={Boolean(feedback)}
          result={feedback ? { correct: feedback.correct } : null}
          onChange={setAnswer}
        />
        {current.round > 0 && !feedback && <p className="hint">Повторяем задание, в котором была ошибка.</p>}
        {error && <p className="error">{error}</p>}
      </main>

      <footer className={`lesson-foot ${feedback ? (feedback.correct ? "ok" : "bad") : ""}`}>
        {feedback ? (
          <div className="feedback" role="status">
            <div className="feedback-title">{feedback.correct ? "Верно!" : "Неверно"}</div>
            {!feedback.correct && feedback.correct_answer && (
              <div className="feedback-answer">
                <strong>Правильный ответ:</strong> {feedback.correct_answer}
              </div>
            )}
            {feedback.explanation && <div className="feedback-text">{feedback.explanation}</div>}
            <button className={`btn ${feedback.correct ? "btn-primary" : "btn-danger"}`} onClick={() => void proceed()} disabled={busy}>
              {feedback.failed ? "Дальше" : "Продолжить"}
            </button>
          </div>
        ) : (
          <button className="btn btn-primary btn-wide" onClick={() => void check()} disabled={!answer || busy}>
            Проверить
          </button>
        )}
      </footer>

      {confirmExit && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Выйти из урока?">
          <div className="modal">
            <h2>Выйти из урока?</h2>
            <p>Прогресс этого прохождения будет потерян.</p>
            <button className="btn btn-primary btn-wide" onClick={() => setConfirmExit(false)}>
              Остаться
            </button>
            <button className="btn btn-ghost btn-wide" onClick={() => navigate("/")}>
              Выйти
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export function pluralDays(n: number): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return "день";
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return "дня";
  return "дней";
}
