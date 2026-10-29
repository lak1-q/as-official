import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { cn } from "cn";
import { ArrowLeft, ChevronLeft, ChevronRight, ClipboardX, LoaderCircle, PartyPopper, Timer, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { ExamReview } from "@/components/exams/exam-review";
import { ExerciseView } from "@/components/exercises/exercise-view";
import { ErrorMessage } from "@/components/page-state";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { errorText } from "@/lib/api";
import {
  type ExamAttempt,
  examAttemptQuery,
  type ExamResult,
  finishAttempt,
  forgetExamResults,
  formatClock,
  formatDuration,
  plural,
  saveAnswer,
  startAttempt,
  type StartTarget,
} from "@/lib/exams";
import type { Answer } from "@/lib/types";

/** Прохождение теста раздела «Экзамены» и его результат с разбором. */
export const Route = createFileRoute("/_auth/exam-attempt/$attemptId")({
  params: {
    parse: ({ attemptId }) => ({ attemptId: Number(attemptId) }),
    stringify: ({ attemptId }) => ({ attemptId: String(attemptId) }),
  },
  loader: ({ context, params }) => context.queryClient.ensureQueryData(examAttemptQuery(params.attemptId)),
  component: AttemptPage,
});

function AttemptPage() {
  const { attemptId } = Route.useParams();
  const { data } = useSuspenseQuery(examAttemptQuery(attemptId));
  if (data.finished && data.result) return <ResultView attempt={data} result={data.result} />;
  return <Player key={data.attempt_id} attempt={data} />;
}

const QUESTIONS: [string, string, string] = ["вопрос", "вопроса", "вопросов"];

// ---------------------------------------------------------------- прохождение

function Player({ attempt }: { attempt: ExamAttempt }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const exercises = attempt.exercises;

  const [answers, setAnswers] = useState<Record<string, Answer>>(attempt.answers);
  // Открываем первый вопрос без ответа (после перезагрузки страницы — там, где остановились).
  const [index, setIndex] = useState(() => Math.max(0, exercises.findIndex((e) => !(String(e.id) in attempt.answers))));
  const [confirmExit, setConfirmExit] = useState(false);
  const [confirmFinish, setConfirmFinish] = useState(false);
  const [saveError, setSaveError] = useState("");
  const secondsLeft = useCountdown(attempt.seconds_left);

  // Ответы уходят на сервер по очереди, чтобы при быстрой смене варианта последним сохранился последний выбор.
  const answersRef = useRef(answers);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const unsaved = useRef(new Set<string>());

  const send = useCallback(
    (key: string) =>
      saveAnswer(attempt.attempt_id, Number(key), answersRef.current[key]).then(() => {
        unsaved.current.delete(key);
        if (unsaved.current.size === 0) setSaveError("");
      }),
    [attempt.attempt_id],
  );

  const save = useCallback(
    (exerciseId: number, answer: Answer | null) => {
      if (!answer) return; // ответ ещё не полный (не все пары собраны)
      const key = String(exerciseId);
      if (JSON.stringify(answersRef.current[key]) === JSON.stringify(answer)) return;
      answersRef.current = { ...answersRef.current, [key]: answer };
      setAnswers(answersRef.current);
      queue.current = queue.current.then(() =>
        send(key).catch((e) => {
          unsaved.current.add(key);
          setSaveError(errorText(e, "Не удалось сохранить ответ"));
        }),
      );
    },
    [send],
  );

  const finish = useMutation({
    mutationFn: async () => {
      await queue.current;
      for (const key of [...unsaved.current]) await send(key); // повторяем то, что не сохранилось
      return finishAttempt(attempt.attempt_id);
    },
    onSuccess: (data) => {
      forgetExamResults(queryClient);
      queryClient.setQueryData(examAttemptQuery(attempt.attempt_id).queryKey, data);
      window.scrollTo?.(0, 0);
    },
  });

  const current = exercises[index];
  const onChange = useCallback((answer: Answer | null) => save(current.id, answer), [save, current.id]);
  const answeredCount = exercises.filter((e) => String(e.id) in answers).length;
  const unanswered = exercises.length - answeredCount;
  const isLast = index === exercises.length - 1;

  const go = (next: number) => setIndex(Math.min(exercises.length - 1, Math.max(0, next)));
  const requestFinish = () => (unanswered > 0 ? setConfirmFinish(true) : finish.mutate());
  const leave = () => void navigate({ to: "/exams/$courseId", params: { courseId: attempt.course_id } });

  // Текущий номер в сетке всегда виден, даже если вопросов сотни.
  const numbers = useRef<(HTMLButtonElement | null)[]>([]);
  useEffect(() => {
    numbers.current[index]?.scrollIntoView?.({ block: "nearest", inline: "center" });
    window.scrollTo?.(0, 0);
  }, [index]);

  // Enter вне кнопок и полей — «Далее».
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Enter" || confirmExit || confirmFinish || finish.isPending) return;
      if ((event.target as HTMLElement).closest("button, a, input, textarea")) return;
      event.preventDefault();
      if (!isLast) go(index + 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <div className="flex min-h-full flex-col" data-testid="exam-player">
      <header className="sticky top-0 z-10 border-b bg-background/95 backdrop-blur">
        <div className="mx-auto flex max-w-2xl items-center gap-2 px-4 pt-3 pb-2">
          <Button variant="ghost" size="icon-lg" aria-label="Выйти из теста" onClick={() => setConfirmExit(true)}>
            <X className="size-6" />
          </Button>
          <div className="grid min-w-0 flex-1">
            <p className="truncate text-sm font-semibold">{attempt.title}</p>
            <p className="text-xs text-muted-foreground tabular-nums" data-testid="answered">
              Отвечено {answeredCount} из {exercises.length}
            </p>
          </div>
          {secondsLeft !== null && (
            <div
              className={cn(
                "flex items-center gap-1 rounded-lg border px-2.5 py-1.5 font-semibold tabular-nums",
                secondsLeft === 0 ? "border-destructive/40 text-destructive" : secondsLeft <= 60 ? "text-destructive" : "",
              )}
              role="timer"
              aria-label={`Осталось ${formatClock(secondsLeft)}`}
              data-testid="timer"
            >
              <Timer className="size-4" aria-hidden />
              {formatClock(secondsLeft)}
            </div>
          )}
        </div>
        <nav aria-label="Вопросы теста" className="mx-auto max-w-2xl overflow-x-auto px-4 pt-1 pb-3">
          <div className="flex w-max gap-1.5">
            {exercises.map((exercise, i) => {
              const answered = String(exercise.id) in answers;
              return (
                <button
                  key={exercise.id}
                  ref={(el) => {
                    numbers.current[i] = el;
                  }}
                  type="button"
                  className={cn(
                    "size-9 shrink-0 rounded-lg border-2 text-sm font-semibold tabular-nums transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                    answered ? "border-primary-shadow bg-primary text-primary-foreground" : "border-border bg-card text-muted-foreground hover:bg-muted",
                    i === index && "ring-2 ring-ring ring-offset-2 ring-offset-background",
                  )}
                  aria-label={`Вопрос ${i + 1}${answered ? ", есть ответ" : ""}`}
                  aria-current={i === index ? "step" : undefined}
                  data-testid="question-number"
                  data-answered={answered}
                  onClick={() => go(i)}
                >
                  {i + 1}
                </button>
              );
            })}
          </div>
        </nav>
      </header>

      <main className="mx-auto grid w-full max-w-2xl flex-1 content-start gap-4 px-4 pt-6 pb-8">
        {secondsLeft === 0 && (
          <Alert variant="destructive" data-testid="time-up">
            <Timer aria-hidden />
            <AlertDescription>Время вышло: XP за этот тест не начислится. Можно ответить на оставшиеся вопросы и посмотреть разбор.</AlertDescription>
          </Alert>
        )}
        <div className="text-sm font-medium text-muted-foreground tabular-nums">
          Вопрос {index + 1} из {exercises.length}
        </div>
        {/* key: при переходе к другому вопросу компонент задания открывается заново с сохранённым ответом */}
        <ExerciseView key={current.id} exercise={current} locked={false} result={null} initial={answers[String(current.id)] ?? null} onChange={onChange} />
        {saveError && <ErrorMessage>{saveError}</ErrorMessage>}
        {finish.isError && <ErrorMessage>{errorText(finish.error, "Не удалось завершить тест")}</ErrorMessage>}
      </main>

      <footer className="sticky bottom-0 border-t-2 bg-background pb-[env(safe-area-inset-bottom)]">
        <div className="mx-auto grid max-w-2xl gap-2 px-4 py-4">
          <div className="grid grid-cols-2 gap-2">
            <Button size="lg" variant="outline" className="h-11 text-base" disabled={index === 0} onClick={() => go(index - 1)}>
              <ChevronLeft data-icon="inline-start" aria-hidden />
              Назад
            </Button>
            <Button size="lg" variant="outline" className="h-11 text-base" disabled={isLast} onClick={() => go(index + 1)}>
              Далее
              <ChevronRight data-icon="inline-end" aria-hidden />
            </Button>
          </div>
          <Button
            size="lg"
            className="h-11 text-base"
            variant={unanswered === 0 || isLast ? "default" : "secondary"}
            disabled={finish.isPending}
            onClick={requestFinish}
          >
            {finish.isPending && <LoaderCircle className="animate-spin" data-icon="inline-start" aria-hidden />}
            Завершить тест
          </Button>
        </div>
      </footer>

      <AlertDialog open={confirmFinish} onOpenChange={setConfirmFinish}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Завершить тест?</AlertDialogTitle>
            <AlertDialogDescription>
              Без ответа {unanswered} {plural(unanswered, QUESTIONS)} — они будут засчитаны как ошибки.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Вернуться к вопросам</AlertDialogCancel>
            <AlertDialogAction onClick={() => finish.mutate()}>Завершить</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={confirmExit} onOpenChange={setConfirmExit}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Выйти из теста?</AlertDialogTitle>
            <AlertDialogDescription>Результат не будет засчитан — тест придётся начать заново.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Остаться</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={leave}>
              Выйти
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/** Обратный отсчёт от значения сервера; null — у теста нет таймера. */
function useCountdown(initialSeconds: number | null): number | null {
  const [deadline] = useState(() => (initialSeconds === null ? null : Date.now() + initialSeconds * 1000));
  const [left, setLeft] = useState(initialSeconds);
  useEffect(() => {
    if (deadline === null) return;
    const tick = () => setLeft(Math.max(0, Math.ceil((deadline - Date.now()) / 1000)));
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [deadline]);
  return left;
}

// ---------------------------------------------------------------- результат

function ResultView({ attempt, result }: { attempt: ExamAttempt; result: ExamResult }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const isFinal = attempt.mode === "full" || attempt.mode === "timed";

  const start = useMutation({
    mutationFn: startAttempt,
    onSuccess: (next) => {
      queryClient.setQueryData(examAttemptQuery(next.attempt_id).queryKey, next);
      void navigate({ to: "/exam-attempt/$attemptId", params: { attemptId: next.attempt_id } });
    },
  });

  const again: StartTarget | null =
    attempt.mode === "full" || attempt.mode === "timed"
      ? { kind: "final", courseId: attempt.course_id, mode: attempt.mode }
      : attempt.lesson_id !== null
        ? { kind: "test", lessonId: attempt.lesson_id }
        : null;
  // Темы итогового теста с ошибками — от самых слабых.
  const weak = isFinal
    ? result.by_topic.filter((t) => t.correct < t.total).sort((a, b) => a.correct / a.total - b.correct / b.total)
    : [];

  return (
    <div className="mx-auto grid max-w-2xl gap-6 px-4 py-6 md:py-10" data-testid="exam-result">
      <Link
        to="/exams/$courseId"
        params={{ courseId: attempt.course_id }}
        className="flex items-center gap-1.5 justify-self-start text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft className="size-4" aria-hidden />К тестам предмета
      </Link>

      <header className="grid justify-items-center gap-2 text-center">
        {result.passed ? (
          <PartyPopper className="size-16 text-primary" aria-hidden />
        ) : (
          <ClipboardX className="size-16 text-muted-foreground" aria-hidden />
        )}
        <h1 className="text-xl font-semibold">{attempt.title}</h1>
        <div className={cn("text-5xl font-bold tabular-nums", result.passed ? "text-success" : "text-foreground")} data-testid="score">
          {result.score} %
        </div>
        <p className={cn("font-semibold", result.passed ? "text-success" : "text-muted-foreground")} data-testid="verdict">
          {result.passed ? "Тест сдан" : `Не сдан — нужно от ${attempt.pass_score} %`}
        </p>
      </header>

      <div className="grid grid-cols-3 gap-3 text-center">
        <Stat value={`${result.correct}/${result.total}`} label="верных ответов" />
        <Stat value={formatDuration(result.time_spent_seconds)} label="время" />
        <Stat value={`+${result.xp}`} label="XP" accent={result.xp > 0} />
      </div>
      <p className="-mt-3 text-center text-sm text-muted-foreground" data-testid="xp-note">
        {xpNote(attempt, result)}
      </p>

      {weak.length > 0 && (
        <section className="grid gap-2 rounded-xl border-2 p-4" aria-labelledby="weak-topics" data-testid="weak-topics">
          <h2 id="weak-topics" className="font-semibold">
            Что повторить
          </h2>
          <ul className="grid gap-1.5">
            {weak.map((t) => (
              <li key={t.lesson_id} className="flex justify-between gap-3 text-sm">
                <span>{t.title}</span>
                <span className="shrink-0 font-medium text-muted-foreground tabular-nums">
                  {t.correct}/{t.total}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="grid gap-2 sm:grid-cols-2">
        {result.mistakes > 0 && (
          <Button
            size="lg"
            className="h-11 text-base"
            disabled={start.isPending}
            onClick={() => start.mutate({ kind: "retry", attemptId: attempt.attempt_id })}
          >
            Повторить ошибки ({result.mistakes})
          </Button>
        )}
        {again && (
          <Button size="lg" variant="outline" className="h-11 text-base" disabled={start.isPending} onClick={() => start.mutate(again)}>
            {attempt.mode === "mistakes" ? "Пройти весь тест" : "Пройти заново"}
          </Button>
        )}
      </div>
      {start.isError && <ErrorMessage>{errorText(start.error, "Не удалось начать тест")}</ErrorMessage>}

      <section className="grid gap-3">
        <h2 className="text-lg font-semibold">Разбор</h2>
        <ExamReview items={result.review} showTopic={isFinal} />
      </section>
    </div>
  );
}

function xpNote(attempt: ExamAttempt, result: ExamResult): string {
  if (result.xp > 0) return "XP начислен за первую сдачу этого теста.";
  if (!result.passed) return `XP начисляется при сдаче от ${attempt.pass_score} %.`;
  if (result.in_time === false) return "Время вышло — XP за этот тест не начислен.";
  if (attempt.mode === "mistakes") return "За работу над ошибками XP не начисляется.";
  return "XP за этот тест уже получен раньше.";
}

function Stat({ value, label, accent = false }: { value: string; label: string; accent?: boolean }) {
  return (
    <div className="grid rounded-xl border-2 p-3">
      <span className={cn("text-xl font-bold tabular-nums", accent && "text-amber-500")}>{value}</span>
      <span className="text-xs text-muted-foreground">{label}</span>
    </div>
  );
}
