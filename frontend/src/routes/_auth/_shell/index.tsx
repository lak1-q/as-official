import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, Flame, LibraryBig, SquareTerminal, Zap } from "lucide-react";
import { GoalProgress } from "@/components/goal-progress";
import { Leaderboard } from "@/components/leaderboard";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { useUser } from "@/lib/auth";
import { pluralDays } from "@/lib/format";
import { coursesQuery, leaderboardQuery, summaryQuery } from "@/lib/queries";
import type { CourseSummary } from "@/lib/types";

/** Главная: открывается сразу после входа и по надписи «Приложение»; в меню её нет. */
export const Route = createFileRoute("/_auth/_shell/")({
  loader: ({ context }) =>
    Promise.all([
      context.queryClient.ensureQueryData(summaryQuery),
      context.queryClient.ensureQueryData(coursesQuery),
      context.queryClient.ensureQueryData(leaderboardQuery),
    ]),
  component: HomePage,
});

const percent = (c: CourseSummary) => (c.lessons_total ? Math.round((c.lessons_completed / c.lessons_total) * 100) : 0);

function HomePage() {
  const user = useUser();
  const { data: summary } = useSuspenseQuery(summaryQuery);
  const { data: courses } = useSuspenseQuery(coursesQuery);
  const { data: leaderboard } = useSuspenseQuery(leaderboardQuery);
  const current = courses.find((c) => c.id === user.current_course_id);

  return (
    <div className="grid gap-6" data-testid="home">
      <div>
        <h1 className="text-2xl font-semibold">Главная</h1>
        <p className="text-muted-foreground">{summary.today.goal_reached ? "Цель на сегодня выполнена — отличная работа!" : "Пара уроков в день — и навык закрепится."}</p>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Card size="sm">
          <CardContent className="flex items-center gap-3">
            <Flame className="size-7 text-orange-500" aria-hidden />
            <div>
              <div className="text-2xl font-bold tabular-nums" data-testid="home-streak">
                {summary.streak}
              </div>
              <div className="text-sm text-muted-foreground">{pluralDays(summary.streak)} подряд</div>
            </div>
          </CardContent>
        </Card>
        <Card size="sm">
          <CardContent className="flex items-center gap-3">
            <Zap className="size-7 text-amber-500" aria-hidden />
            <div>
              <div className="text-2xl font-bold tabular-nums">{summary.total_xp}</div>
              <div className="text-sm text-muted-foreground">всего XP</div>
            </div>
          </CardContent>
        </Card>
        <Card size="sm" className="col-span-2">
          <CardContent>
            <GoalProgress today={summary.today} label="Цель на сегодня" />
          </CardContent>
        </Card>
      </div>

      {current ? (
        <Card className="ring-2 ring-primary" data-testid="home-continue">
          <CardHeader>
            <CardDescription>Продолжить обучение</CardDescription>
            <CardTitle className="text-lg">{current.title}</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-1.5">
            <div className="flex justify-between text-sm">
              <span className="text-muted-foreground">Пройдено уроков</span>
              <span className="font-medium tabular-nums">
                {current.lessons_completed}/{current.lessons_total}
              </span>
            </div>
            <Progress value={percent(current)} className="h-2" aria-label={`Прогресс курса «${current.title}»`} />
          </CardContent>
          <CardFooter>
            <Button size="lg" className="w-full" asChild>
              <Link to="/courses/$courseId" params={{ courseId: current.id }}>
                Продолжить
                <ArrowRight data-icon="inline-end" aria-hidden />
              </Link>
            </Button>
          </CardFooter>
        </Card>
      ) : (
        <Card data-testid="home-continue">
          <CardHeader>
            <CardTitle className="text-lg">Начните первый курс</CardTitle>
            <CardDescription>Выберите курс — с него начнётся ваш путь.</CardDescription>
          </CardHeader>
          <CardFooter>
            <Button size="lg" className="w-full" asChild>
              <Link to="/courses">
                <LibraryBig aria-hidden />
                Выбрать курс
              </Link>
            </Button>
          </CardFooter>
        </Card>
      )}

      <Leaderboard data={leaderboard} />

      <Link to="/playground" className="flex items-center gap-3 rounded-xl border border-dashed p-4 transition-colors hover:bg-muted">
        <SquareTerminal className="size-6 text-primary" aria-hidden />
        <div>
          <div className="font-medium">Песочница</div>
          <div className="text-sm text-muted-foreground">Напишите и запустите любой код на Python.</div>
        </div>
      </Link>
    </div>
  );
}
