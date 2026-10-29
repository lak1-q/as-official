import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { cn } from "cn";
import { ArrowLeft, Circle, CircleCheck, ListChecks, LoaderCircle, Timer } from "lucide-react";
import type { ReactNode } from "react";
import { ErrorMessage } from "@/components/page-state";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { errorText } from "@/lib/api";
import { type BestResult, examAttemptQuery, examCourseQuery, plural, startAttempt, type StartTarget } from "@/lib/exams";

/** Экзаменационный курс: итоговые тесты и тесты по вопросам экзамена, сгруппированные по разделам. */
export const Route = createFileRoute("/_auth/_shell/exams/$courseId")({
  params: {
    parse: ({ courseId }) => ({ courseId: Number(courseId) }),
    stringify: ({ courseId }) => ({ courseId: String(courseId) }),
  },
  loader: ({ context, params }) => context.queryClient.ensureQueryData(examCourseQuery(params.courseId)),
  component: ExamCoursePage,
});

const TASKS: [string, string, string] = ["задание", "задания", "заданий"];

function ExamCoursePage() {
  const { courseId } = Route.useParams();
  const { data } = useSuspenseQuery(examCourseQuery(courseId));
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const start = useMutation({
    mutationFn: (target: StartTarget) => startAttempt(target),
    onSuccess: (attempt) => {
      queryClient.setQueryData(examAttemptQuery(attempt.attempt_id).queryKey, attempt);
      void navigate({ to: "/exam-attempt/$attemptId", params: { attemptId: attempt.attempt_id } });
    },
  });
  const pendingKey = start.isPending ? targetKey(start.variables) : null;

  const tests = data.sections.flatMap((s) => s.tests);
  const passed = tests.filter((t) => t.passed).length;
  const { full, timed } = data.finals;

  return (
    <div className="grid gap-6" data-testid="exam-course">
      <div className="grid gap-3">
        <Link
          to="/exams"
          className="flex items-center gap-1.5 justify-self-start text-sm text-muted-foreground transition-colors hover:text-foreground"
        >
          <ArrowLeft className="size-4" aria-hidden />
          Все экзамены
        </Link>
        <h1 className="text-2xl font-semibold" data-testid="exam-course-title">
          {data.course.title}
        </h1>
        <div className="grid gap-1.5">
          <div className="flex justify-between text-sm">
            <span className="text-muted-foreground">Сдано тестов (от {data.pass_score} % верных)</span>
            <span className="font-medium tabular-nums">
              {passed}/{tests.length}
            </span>
          </div>
          <Progress value={tests.length ? (passed / tests.length) * 100 : 0} className="h-2" aria-label="Сдано тестов" />
        </div>
      </div>

      {start.isError && <ErrorMessage>{errorText(start.error, "Не удалось начать тест")}</ErrorMessage>}

      <section className="grid gap-3 sm:grid-cols-2" aria-label="Итоговые тесты">
        <FinalCard
          icon={<ListChecks className="size-5" aria-hidden />}
          title={full.title}
          details={`${full.exercise_count} ${plural(full.exercise_count, TASKS)} · без таймера`}
          xp={data.xp.full}
          passScore={data.pass_score}
          result={full}
          pending={pendingKey === "final-full"}
          disabled={start.isPending || full.exercise_count === 0}
          onStart={() => start.mutate({ kind: "final", courseId, mode: "full" })}
        />
        <FinalCard
          icon={<Timer className="size-5" aria-hidden />}
          title={timed.title}
          details={`${timed.exercise_count} случайных ${plural(timed.exercise_count, TASKS)} · ${timed.minutes} минут`}
          xp={data.xp.timed}
          passScore={data.pass_score}
          xpNote="если уложиться во время"
          result={timed}
          pending={pendingKey === "final-timed"}
          disabled={start.isPending || timed.exercise_count === 0}
          onStart={() => start.mutate({ kind: "final", courseId, mode: "timed" })}
        />
      </section>

      {data.sections.length === 0 && <p className="text-muted-foreground">Пока нет опубликованных тестов.</p>}

      {data.sections.map((section) => (
        <section key={section.id} className="grid gap-3" data-testid="exam-section">
          <Card className="border-b-4 border-primary-shadow bg-primary px-5 text-primary-foreground ring-0">
            <div className="text-xs font-semibold tracking-wide uppercase opacity-80">Раздел {section.number}</div>
            <h2 className="text-lg font-semibold">{section.title}</h2>
          </Card>
          <ul className="grid gap-2">
            {section.tests.map((test) => (
              <li key={test.id}>
                <button
                  type="button"
                  className="flex w-full items-center gap-3 rounded-xl border-2 border-b-4 bg-card px-4 py-3 text-left transition-colors outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-default disabled:opacity-60 active:enabled:translate-y-px"
                  data-testid="exam-test"
                  data-test-id={test.id}
                  data-passed={test.passed}
                  disabled={start.isPending}
                  aria-label={`Начать тест: ${test.title}`}
                  onClick={() => start.mutate({ kind: "test", lessonId: test.id })}
                >
                  {pendingKey === `test-${test.id}` ? (
                    <LoaderCircle className="size-6 shrink-0 animate-spin text-muted-foreground" aria-hidden />
                  ) : test.passed ? (
                    <CircleCheck className="size-6 shrink-0 text-success" aria-hidden />
                  ) : (
                    <Circle className="size-6 shrink-0 text-muted-foreground/50" aria-hidden />
                  )}
                  <span className="grid min-w-0 flex-1 gap-0.5">
                    <span className="font-medium">{test.title}</span>
                    <span className="text-sm text-muted-foreground">
                      {test.exercise_count} {plural(test.exercise_count, TASKS)}
                      {test.attempts > 0 && ` · ${test.attempts} ${plural(test.attempts, ["попытка", "попытки", "попыток"])}`}
                    </span>
                  </span>
                  <ScoreBadge result={test} passScore={data.pass_score} />
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function targetKey(target: StartTarget | undefined): string | null {
  if (!target) return null;
  if (target.kind === "test") return `test-${target.lessonId}`;
  if (target.kind === "final") return `final-${target.mode}`;
  return `retry-${target.attemptId}`;
}

/** Лучший результат: зелёный — сдан, жёлтый — не дотянул до порога, прочерк — не проходил. */
export function ScoreBadge({ result, passScore }: { result: BestResult; passScore: number }) {
  if (result.best_score === null)
    return (
      <span className="shrink-0 text-sm text-muted-foreground" aria-label="Ещё не проходили">
        —
      </span>
    );
  return (
    <span
      className={cn(
        "shrink-0 rounded-lg px-2 py-0.5 text-sm font-semibold tabular-nums",
        result.best_score >= passScore ? "bg-success/15 text-success" : "bg-amber-500/15 text-amber-600 dark:text-amber-400",
      )}
      aria-label={`Лучший результат ${result.best_score} %`}
    >
      {result.best_score} %
    </span>
  );
}

type FinalCardProps = {
  icon: ReactNode;
  title: string;
  details: string;
  xp: number;
  xpNote?: string;
  passScore: number;
  result: BestResult;
  pending: boolean;
  disabled: boolean;
  onStart: () => void;
};

function FinalCard({ icon, title, details, xp, xpNote, passScore, result, pending, disabled, onStart }: FinalCardProps) {
  return (
    <Card size="sm" data-testid="exam-final">
      <CardHeader>
        <div className="flex items-start justify-between gap-2">
          <div className="flex size-9 items-center justify-center rounded-lg bg-accent text-accent-foreground">{icon}</div>
          <ScoreBadge result={result} passScore={passScore} />
        </div>
        <CardTitle className="pt-1">{title}</CardTitle>
        <CardDescription>{details}</CardDescription>
      </CardHeader>
      <CardContent className="text-sm text-muted-foreground">
        {result.xp_earned ? "XP за этот тест уже получен" : `+${xp} XP за первую сдачу${xpNote ? `, ${xpNote}` : ""}`}
      </CardContent>
      <CardFooter className="mt-auto">
        <Button className="w-full" variant="outline" disabled={disabled} onClick={onStart}>
          {pending && <LoaderCircle className="animate-spin" data-icon="inline-start" aria-hidden />}
          {result.attempts > 0 ? "Пройти ещё раз" : "Начать"}
        </Button>
      </CardFooter>
    </Card>
  );
}
