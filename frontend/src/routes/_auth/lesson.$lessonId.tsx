import { useMutation, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { cn } from "cn";
import { CircleCheck, CircleX, Flame, Heart, HeartCrack, PartyPopper, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { TestResults } from "@/components/code/test-results";
import { ExerciseView } from "@/components/exercises/exercise-view";
import { GoalProgress } from "@/components/goal-progress";
import { ErrorMessage, Loading } from "@/components/page-state";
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
import { Progress } from "@/components/ui/progress";
import { api, errorText } from "@/lib/api";
import { pluralDays } from "@/lib/format";
import { coursesQuery } from "@/lib/queries";
import type { Answer, AnswerResult, CodeDetails, CompleteResult, Exercise, StartedLesson } from "@/lib/types";

export const Route = createFileRoute("/_auth/lesson/$lessonId")({
  component: LessonPage,
});

type QueueItem = { exercise: Exercise; round: number };
type Phase = "loading" | "play" | "failed" | "done" | "error";

function LessonPage() {
  const { lessonId } = Route.useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [phase, setPhase] = useState<Phase>("loading");
  const [error, setError] = useState("");
  const [session, setSession] = useState<StartedLesson | null>(null);
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [total, setTotal] = useState(0);
  const [solved, setSolved] = useState(0);
  const [hearts, setHearts] = useState(3);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [feedback, setFeedback] = useState<AnswerResult | null>(null);
  // Задача на код не прошла тесты: показываем результаты, ошибка не засчитана.
  const [codeDetails, setCodeDetails] = useState<CodeDetails | null>(null);
  const [summary, setSummary] = useState<CompleteResult | null>(null);
  const [confirmExit, setConfirmExit] = useState(false);
  const startedFor = useRef<string | null>(null);

  const startLesson = useMutation({
    mutationFn: () => api<StartedLesson>(`/lessons/${lessonId}/start`, { method: "POST" }),
    onMutate: () => setPhase("loading"),
    onSuccess: (data) => {
      setSession(data);
      setQueue(data.lesson.exercises.map((exercise) => ({ exercise, round: 0 })));
      setTotal(data.lesson.exercises.length);
      setSolved(0);
      setHearts(data.max_mistakes);
      setAnswer(null);
      setFeedback(null);
      setPhase("play");
    },
    onError: (e) => {
      setError(errorText(e, "Не удалось открыть урок"));
      setPhase("error");
    },
  });
  const start = startLesson.mutate;

  const sendAnswer = useMutation({
    mutationFn: (body: { attempt: number; exercise_id: number; answer: Answer; give_up?: boolean }) =>
      api<AnswerResult>(`/attempts/${body.attempt}/answer`, {
        method: "POST",
        body: { exercise_id: body.exercise_id, answer: body.answer, give_up: body.give_up ?? false },
      }),
    onSuccess: (result) => {
      if (result.retry) {
        setCodeDetails(result.details);
        return;
      }
      setCodeDetails(null);
      setFeedback(result);
      setHearts(result.hearts_left);
      if (result.correct) setSolved((n) => n + 1);
    },
    onError: (e) => setError(errorText(e, "Не удалось проверить ответ")),
  });

  const complete = useMutation({
    mutationFn: (attempt: number) => api<CompleteResult>(`/attempts/${attempt}/complete`, { method: "POST" }),
    onSuccess: (result) => {
      setSummary(result);
      setQueue([]);
      setPhase("done");
      // Путь и прогресс сейчас не на экране: убираем их из кэша, чтобы при возврате загрузить заново.
      for (const key of [["course"], ["progress"], ["summary"], ["leaderboard"], coursesQuery.queryKey]) queryClient.removeQueries({ queryKey: key });
    },
    onError: (e) => {
      setError(errorText(e, "Не удалось завершить урок"));
      setPhase("error");
    },
  });

  useEffect(() => {
    if (startedFor.current === lessonId) return; // защита от двойного запуска в StrictMode
    startedFor.current = lessonId;
    start();
  }, [lessonId, start]);

  const busy = sendAnswer.isPending || complete.isPending;

  // Назад — на путь курса этого урока (пока урок не открылся, курс неизвестен — на главную).
  const back = () =>
    void (session
      ? navigate({ to: "/courses/$courseId", params: { courseId: session.lesson.course_id } })
      : navigate({ to: "/" }));
  const current = queue[0];

  const check = () => {
    if (!session || !current || !answer || busy || feedback) return;
    sendAnswer.mutate({ attempt: session.attempt_id, exercise_id: current.exercise.id, answer });
  };

  // «Показать решение» в задаче на код: засчитывается как ошибка, задача вернётся в конец урока.
  const giveUp = () => {
    if (!session || !current || busy || feedback) return;
    sendAnswer.mutate({ attempt: session.attempt_id, exercise_id: current.exercise.id, answer: answer ?? {}, give_up: true });
  };

  const proceed = () => {
    if (!session || !feedback || !current || busy) return;
    if (feedback.failed) {
      setPhase("failed");
      return;
    }
    // Неверно решённое задание возвращается в конец урока.
    const rest = queue.slice(1);
    if (!feedback.correct) rest.push({ exercise: current.exercise, round: current.round + 1 });
    setFeedback(null);
    setCodeDetails(null);
    setAnswer(null);
    setError("");
    if (rest.length > 0) setQueue(rest);
    else complete.mutate(session.attempt_id);
  };

  // Enter — «Проверить» / «Продолжить». На кнопках Enter и так нажимает саму кнопку.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Enter" || phase !== "play" || confirmExit) return;
      // На кнопках Enter нажимает саму кнопку, в редакторе и полях — переносит строку или вводит текст.
      if ((event.target as HTMLElement).closest("button, a, input, textarea, .cm-editor")) return;
      event.preventDefault();
      if (feedback) proceed();
      else check();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (phase === "loading") return <Loading label="Открываем урок…" />;

  if (phase === "error")
    return (
      <EndScreen>
        <ErrorMessage>{error}</ErrorMessage>
        <Button size="lg" onClick={back}>
          К пути курса
        </Button>
      </EndScreen>
    );

  if (phase === "failed")
    return (
      <EndScreen>
        <HeartCrack className="size-20 text-destructive" aria-hidden />
        <h1 className="text-2xl font-semibold">Сердца закончились</h1>
        <p className="text-muted-foreground">Урок нужно пройти заново. Повторите материал и попробуйте ещё раз.</p>
        <div className="grid w-full gap-2">
          <Button size="lg" className="h-11 text-base" onClick={() => start()}>
            Попробовать заново
          </Button>
          <Button size="lg" variant="ghost" onClick={back}>
            К пути курса
          </Button>
        </div>
      </EndScreen>
    );

  if (phase === "done" && summary)
    return (
      <EndScreen testId="lesson-done">
        <PartyPopper className="size-20 text-primary" aria-hidden />
        <h1 className="text-2xl font-semibold">Урок пройден!</h1>
        <div className="grid w-full grid-cols-2 gap-3">
          <div className="grid rounded-xl border-2 p-3">
            <span className="text-3xl font-bold text-amber-500 tabular-nums">+{summary.xp}</span>
            <span className="text-sm text-muted-foreground">XP{summary.perfect ? " · без ошибок" : ""}</span>
          </div>
          <div className="grid rounded-xl border-2 p-3">
            <span className="flex items-center justify-center gap-1 text-3xl font-bold text-orange-500 tabular-nums">
              <Flame className="size-7" aria-hidden /> {summary.streak}
            </span>
            <span className="text-sm text-muted-foreground">{pluralDays(summary.streak)} подряд</span>
          </div>
        </div>
        <GoalProgress today={summary.today} className="w-full text-left" />
        {summary.today.goal_reached && <p className="font-semibold text-success">Цель на сегодня выполнена!</p>}
        <Button size="lg" className="h-11 w-full text-base" onClick={back}>
          Продолжить
        </Button>
      </EndScreen>
    );

  if (!session || !current) return null;

  return (
    <div className="flex min-h-full flex-col">
      <header className="mx-auto flex w-full max-w-2xl items-center gap-3 px-4 py-3">
        <Button variant="ghost" size="icon-lg" aria-label="Выйти из урока" onClick={() => setConfirmExit(true)}>
          <X className="size-6" />
        </Button>
        <Progress value={(solved / total) * 100} className="h-3 flex-1" aria-label="Пройдено заданий" />
        <div
          className="flex items-center gap-1 font-semibold text-destructive tabular-nums"
          aria-label={`Сердец: ${hearts}`}
          data-testid="hearts"
          data-hearts={hearts}
        >
          <Heart className="size-6 fill-current" aria-hidden /> {hearts}
        </div>
      </header>

      <main className="mx-auto grid w-full max-w-2xl flex-1 content-start gap-4 px-4 pt-4 pb-8">
        <ExerciseView
          key={`${current.exercise.id}-${current.round}`}
          exercise={current.exercise}
          locked={Boolean(feedback)}
          result={feedback ? { correct: feedback.correct } : null}
          onChange={setAnswer}
        />
        {codeDetails && !feedback && <TestResults details={codeDetails} />}
        {current.round > 0 && !feedback && <p className="text-sm text-muted-foreground">Повторяем задание, в котором была ошибка.</p>}
        {error && <ErrorMessage>{error}</ErrorMessage>}
      </main>

      <footer
        data-testid="lesson-foot"
        className={cn(
          "sticky bottom-0 border-t-2 bg-background pb-[env(safe-area-inset-bottom)]",
          feedback?.correct && "border-success/30 bg-success/10",
          feedback && !feedback.correct && "border-destructive/30 bg-destructive/10",
        )}
      >
        <div className="mx-auto grid max-w-2xl gap-3 px-4 py-4">
          {feedback ? (
            <div className="grid gap-2" role="status">
              <div
                className={cn(
                  "flex items-center gap-2 text-xl font-bold",
                  feedback.correct ? "text-success" : "text-destructive",
                )}
              >
                {feedback.correct ? <CircleCheck aria-hidden /> : <CircleX aria-hidden />}
                {feedback.correct ? "Верно!" : "Неверно"}
              </div>
              {!feedback.correct && feedback.correct_answer && <CorrectAnswer type={current.exercise.type} text={feedback.correct_answer} />}
              {feedback.explanation && <p className="text-muted-foreground">{feedback.explanation}</p>}
              <Button
                size="lg"
                className={cn(
                  "h-11 text-base",
                  feedback.correct ? "bg-success text-success-foreground hover:bg-success/85" : "bg-destructive text-white hover:bg-destructive/85",
                )}
                onClick={proceed}
                disabled={busy}
              >
                {feedback.failed ? "Дальше" : "Продолжить"}
              </Button>
            </div>
          ) : (
            <div className="flex gap-2">
              <Button size="lg" className="h-11 flex-1 text-base" onClick={check} disabled={!answer || busy}>
                {sendAnswer.isPending && current.exercise.type === "code" ? "Проверяем…" : "Проверить"}
              </Button>
              {current.exercise.type === "code" && (
                <Button size="lg" variant="outline" className="h-11" onClick={giveUp} disabled={busy}>
                  Показать решение
                </Button>
              )}
            </div>
          )}
        </div>
      </footer>

      <AlertDialog open={confirmExit} onOpenChange={setConfirmExit}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Выйти из урока?</AlertDialogTitle>
            <AlertDialogDescription>Прогресс этого прохождения будет потерян.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Остаться</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={back}>
              Выйти
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function EndScreen({ children, testId }: { children: ReactNode; testId?: string }) {
  return (
    <div className="mx-auto flex min-h-full max-w-md flex-col items-center justify-center gap-4 px-4 py-12 text-center" data-testid={testId}>
      {children}
    </div>
  );
}

/** Правильный ответ: решение задачи на код и многострочный вывод — блоком кода. */
function CorrectAnswer({ type, text }: { type: Exercise["type"]; text: string }) {
  if (type === "code" || type === "predict")
    return (
      <div className="grid gap-1">
        <strong>{type === "code" ? "Пример решения:" : "Правильный вывод:"}</strong>
        <pre className="max-h-64 overflow-auto rounded-lg bg-background/70 p-3 font-mono text-sm whitespace-pre-wrap" data-testid="correct-code">
          {text}
        </pre>
      </div>
    );
  return (
    <p>
      <strong>Правильный ответ:</strong> {text}
    </p>
  );
}
