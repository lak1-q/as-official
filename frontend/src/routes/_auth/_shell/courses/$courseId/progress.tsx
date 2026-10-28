import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { cn } from "cn";
import { BookOpen, Flame, Timer, Zap, type LucideIcon } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { minutes, pluralDays, weekday } from "@/lib/format";
import { progressQuery } from "@/lib/queries";

/** Вкладка «Прогресс» курса. */
export const Route = createFileRoute("/_auth/_shell/courses/$courseId/progress")({
  loader: ({ context, params }) => context.queryClient.ensureQueryData(progressQuery(params.courseId)),
  component: ProgressPage,
});

function Stat({ icon: Icon, value, label, tone }: { icon: LucideIcon; value: string; label: string; tone: string }) {
  return (
    <Card size="sm" data-testid="stat-card">
      <CardContent className="grid gap-1">
        <div className="flex items-center gap-2 text-2xl font-bold tabular-nums">
          <Icon className={cn("size-6", tone)} aria-hidden />
          {value}
        </div>
        <div className="text-sm text-muted-foreground">{label}</div>
      </CardContent>
    </Card>
  );
}

function ProgressPage() {
  const { courseId } = Route.useParams();
  const { data } = useSuspenseQuery(progressQuery(courseId));
  const maxXp = Math.max(15, ...data.last_days.map((d) => d.xp));

  return (
    <div className="grid gap-6">
      <p className="text-sm text-muted-foreground">Уроки и точность — по этому курсу. XP и серия дней — общие для всех курсов.</p>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat icon={Zap} tone="text-amber-500" value={String(data.total_xp)} label="всего XP" />
        <Stat icon={Flame} tone="text-orange-500" value={String(data.streak)} label={`${pluralDays(data.streak)} подряд`} />
        <Stat
          icon={BookOpen}
          tone="text-primary"
          value={`${data.lessons_completed}/${data.lessons_total}`}
          label="уроков пройдено"
        />
        <Stat
          icon={Timer}
          tone="text-sky-500"
          value={`${minutes(data.today.minutes)}/${data.today.goal_minutes}`}
          label="минут сегодня"
        />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>XP за 7 дней</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid h-44 grid-cols-7 gap-2" role="img" aria-label="XP за последние 7 дней">
            {data.last_days.map((d) => (
              <div key={d.day} className="grid grid-rows-[auto_1fr_auto] gap-1 text-center">
                <div className="h-4 text-xs font-medium tabular-nums">{d.xp || ""}</div>
                <div className="flex items-end">
                  <div
                    className={cn("w-full rounded-md", d.xp ? "bg-primary" : "bg-muted")}
                    style={{ height: `${Math.max(4, (d.xp / maxXp) * 100)}%` }}
                  />
                </div>
                <div className="text-xs text-muted-foreground">{weekday(d.day)}</div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Точность по разделам</CardTitle>
        </CardHeader>
        <CardContent>
          <ul className="grid gap-4">
            {data.accuracy_by_section.map((s) => (
              <li key={s.section_id} className="grid gap-1.5">
                <div className="flex justify-between gap-3 text-sm">
                  <span>
                    {s.number}. {s.title}
                  </span>
                  <strong className="tabular-nums" data-testid="accuracy-value">
                    {s.accuracy === null ? "—" : `${s.accuracy}%`}
                  </strong>
                </div>
                <Progress
                  value={s.accuracy ?? 0}
                  aria-label={`Точность: ${s.title}`}
                  className={cn("h-2", s.accuracy !== null && s.accuracy < 60 && "[&>[data-slot=progress-indicator]]:bg-warning")}
                />
                <div className="text-xs text-muted-foreground">
                  {s.answered ? `${s.correct} из ${s.answered} ответов верно` : "Пока нет ответов"}
                </div>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
