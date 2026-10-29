/** Раздел «Экзамены»: типы, запросы и действия (сервер — backend/app/routers/exams.py). */
import { queryOptions, type QueryClient } from "@tanstack/react-query";
import { api } from "./api";
import type { Answer, Exercise } from "./types";

/** Карточка экзаменационного курса (один курс — один предмет). */
export type ExamCourseSummary = {
  id: number;
  slug: string;
  title: string;
  description: string;
  tests_total: number;
  tests_passed: number;
};

/** Лучший результат пользователя в тесте; best_score — null, если тест ещё не проходили. */
export type BestResult = { best_score: number | null; passed: boolean; xp_earned: boolean; attempts: number };

export type ExamTest = { id: number; number: number; title: string; exercise_count: number } & BestResult;

export type FinalMode = "full" | "timed";

export type ExamCourse = {
  course: { id: number; slug: string; title: string; description: string };
  pass_score: number;
  xp: { test: number; full: number; timed: number };
  sections: { id: number; number: number; title: string; tests: ExamTest[] }[];
  finals: {
    full: { title: string; exercise_count: number } & BestResult;
    timed: { title: string; exercise_count: number; minutes: number } & BestResult;
  };
};

export type AttemptMode = "test" | "mistakes" | FinalMode;

/** Разбор одного задания после завершения теста. payload — исходное условие, без перемешивания. */
export type ReviewItem = {
  exercise_id: number;
  type: Exercise["type"];
  topic: string;
  payload: Record<string, unknown> & { prompt: string };
  /** Правильный ответ в формате сервера: у choice — {correct: индекс}, у matching — {pairs: {левое: правое}}. */
  answer: Record<string, unknown>;
  your_answer: Answer | null;
  correct: boolean;
  correct_answer: string;
  explanation: string;
};

export type TopicResult = { lesson_id: number; title: string; correct: number; total: number };

export type ExamResult = {
  correct: number;
  total: number;
  mistakes: number;
  score: number;
  passed: boolean;
  /** Только у теста на время: завершён ли он до истечения таймера. */
  in_time: boolean | null;
  xp: number;
  time_spent_seconds: number;
  by_topic: TopicResult[];
  review: ReviewItem[];
};

export type ExamAttempt = {
  attempt_id: number;
  mode: AttemptMode;
  course_id: number;
  lesson_id: number | null;
  title: string;
  pass_score: number;
  started_at: string;
  deadline: string | null;
  /** Сколько секунд осталось у теста на время (по часам сервера); null — таймера нет. */
  seconds_left: number | null;
  exercises: Exercise[];
  /** Уже данные ответы: id задания → ответ. */
  answers: Record<string, Answer>;
  finished: boolean;
  result: ExamResult | null;
};

export const examsQuery = queryOptions({
  queryKey: ["exams"],
  queryFn: () => api<ExamCourseSummary[]>("/exams"),
});

export const examCourseQuery = (id: number) =>
  queryOptions({
    queryKey: ["exams", id],
    queryFn: () => api<ExamCourse>(`/exams/${id}`),
  });

export const examAttemptQuery = (id: number) =>
  queryOptions({
    queryKey: ["exam-attempt", id],
    queryFn: () => api<ExamAttempt>(`/exams/attempts/${id}`),
    // Попытка меняется только действиями самого пользователя — повторно с сервера не перечитываем.
    staleTime: Infinity,
  });

/** Начать тест: по экзаменационному вопросу, итоговый или повтор ошибок завершённой попытки. */
export type StartTarget = { kind: "test"; lessonId: number } | { kind: "final"; courseId: number; mode: FinalMode } | { kind: "retry"; attemptId: number };

export function startAttempt(target: StartTarget): Promise<ExamAttempt> {
  const path =
    target.kind === "test"
      ? `/exams/tests/${target.lessonId}/start`
      : target.kind === "final"
        ? `/exams/${target.courseId}/final/${target.mode}/start`
        : `/exams/attempts/${target.attemptId}/retry`;
  return api<ExamAttempt>(path, { method: "POST" });
}

export const saveAnswer = (attemptId: number, exerciseId: number, answer: Answer) =>
  api<{ answered: number; total: number }>(`/exams/attempts/${attemptId}/answer`, {
    method: "POST",
    body: { exercise_id: exerciseId, answer },
  });

export const finishAttempt = (attemptId: number) => api<ExamAttempt>(`/exams/attempts/${attemptId}/finish`, { method: "POST" });

/** После завершения теста списки результатов, XP и рейтинг на других экранах устарели. */
export function forgetExamResults(queryClient: QueryClient) {
  for (const key of [["exams"], ["summary"], ["leaderboard"]]) queryClient.removeQueries({ queryKey: key });
}

/** Время вида «3 мин 05 с» или «45 с». */
export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const m = Math.floor(s / 60);
  return m ? `${m} мин ${String(s % 60).padStart(2, "0")} с` : `${s} с`;
}

/** Таймер вида 19:05. */
export function formatClock(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** Склонение: 1 тест, 2 теста, 5 тестов. */
export function plural(n: number, [one, few, many]: [string, string, string]): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return few;
  return many;
}
