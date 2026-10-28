import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { cn } from "cn";
import { BookOpen, Check, Flame, Lock, Star } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { GoalProgress } from "@/components/goal-progress";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { pluralDays } from "@/lib/format";
import { courseQuery } from "@/lib/queries";
import type { CourseLesson, LessonState } from "@/lib/types";

/** Вкладка «Путь» курса. */
export const Route = createFileRoute("/_auth/_shell/courses/$courseId/")({
  loader: ({ context, params }) => context.queryClient.ensureQueryData(courseQuery(params.courseId)),
  component: PathPage,
});

// Горизонтальные смещения узлов дают «извилистую» тропу.
const OFFSETS = [0, 36, 56, 36, 0, -36, -56, -36];

const NODE_STYLE: Record<LessonState, string> = {
  completed: "border-amber-600 bg-amber-400 text-white",
  available: "border-primary-shadow bg-primary text-primary-foreground",
  locked: "border-border bg-muted text-muted-foreground",
};

const NODE_ICON = { completed: Check, available: Star, locked: Lock } satisfies Record<LessonState, unknown>;

function PathPage() {
  const { courseId } = Route.useParams();
  const { data: course } = useSuspenseQuery(courseQuery(courseId));
  const [selected, setSelected] = useState<CourseLesson | null>(null);
  const currentRef = useRef<HTMLButtonElement>(null);

  // Возвращаясь на путь, сразу показываем текущий урок, а не начало курса.
  useEffect(() => {
    currentRef.current?.scrollIntoView({ block: "center" });
  }, []);

  let nodeIndex = 0;

  return (
    <div className="grid gap-8" data-testid="path">
      <header className="sticky top-0 z-10 -mx-4 grid grid-cols-[auto_auto_1fr] items-center gap-2 bg-background/95 px-4 py-2 backdrop-blur md:static md:mx-0 md:px-0">
        <div className="flex items-center gap-1.5 rounded-lg border px-3 py-2 font-semibold text-orange-500" title="Серия дней" data-testid="streak">
          <Flame className="size-5" aria-hidden />
          <span className="tabular-nums">{course.streak}</span>
          <span className="text-sm font-medium text-muted-foreground">{pluralDays(course.streak)}</span>
        </div>
        <div className="flex items-center gap-1.5 rounded-lg border px-3 py-2 font-semibold" title="Пройдено уроков">
          <BookOpen className="size-5 text-primary" aria-hidden />
          <span className="tabular-nums">
            {course.lessons_completed}/{course.lessons_total}
          </span>
        </div>
        <GoalProgress today={course.today} label="Цель дня" className="rounded-lg border px-3 py-1.5" />
      </header>

      {course.sections.length === 0 && <p className="text-muted-foreground">Пока нет опубликованных уроков.</p>}

      {course.sections.map((section) => (
        <section key={section.id} className="grid gap-6" data-testid="path-section">
          <Card className="border-b-4 border-primary-shadow bg-primary px-5 text-primary-foreground ring-0">
            <div className="text-xs font-semibold tracking-wide uppercase opacity-80">Раздел {section.number}</div>
            <h2 className="text-lg font-semibold">{section.title}</h2>
          </Card>
          <div className="grid justify-items-center gap-5">
            {section.lessons.map((lesson) => {
              const offset = OFFSETS[nodeIndex++ % OFFSETS.length];
              const isCurrent = lesson.id === course.current_lesson_id;
              const Icon = NODE_ICON[lesson.state];
              return (
                <div key={lesson.id} className="relative" style={{ transform: `translateX(${offset}px)` }}>
                  {isCurrent && (
                    <span aria-hidden className="absolute inset-0 rounded-full bg-primary/30 motion-safe:animate-ping" />
                  )}
                  <button
                    ref={isCurrent ? currentRef : undefined}
                    type="button"
                    className={cn(
                      "relative flex size-18 items-center justify-center rounded-full border-b-[6px] transition-transform outline-none focus-visible:ring-4 focus-visible:ring-ring/50 active:translate-y-0.5 active:border-b-2",
                      NODE_STYLE[lesson.state],
                    )}
                    data-testid="lesson-node"
                    data-lesson-id={lesson.id}
                    data-state={lesson.state}
                    aria-label={`Урок ${lesson.number}: ${lesson.title}`}
                    aria-haspopup="dialog"
                    onClick={() => setSelected(lesson)}
                  >
                    <Icon className="size-8" strokeWidth={2.5} aria-hidden />
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      ))}

      <Sheet open={selected !== null} onOpenChange={(open) => !open && setSelected(null)}>
        <SheetContent side="bottom" className="mx-auto max-w-lg rounded-t-2xl">
          {selected && (
            <>
              <SheetHeader>
                <SheetTitle className="text-lg">{selected.title}</SheetTitle>
                <SheetDescription>{selected.exercise_count} заданий</SheetDescription>
              </SheetHeader>
              <div className="px-4 pb-6">
                {selected.state === "locked" ? (
                  <p className="text-muted-foreground">Сначала пройдите предыдущие уроки.</p>
                ) : (
                  <Button size="lg" className="h-11 w-full text-base" asChild>
                    <Link to="/lesson/$lessonId" params={{ lessonId: String(selected.id) }}>
                      {selected.state === "completed" ? "Повторить" : "Начать"}
                    </Link>
                  </Button>
                )}
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}
