import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { cn } from "cn";
import { ArrowRight, Check, GraduationCap } from "lucide-react";
import { ErrorMessage } from "@/components/page-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { errorText } from "@/lib/api";
import { useUpdateUser } from "@/lib/auth";
import { coursesQuery } from "@/lib/queries";
import type { CourseSummary } from "@/lib/types";

/** Выбор курса: открывается после входа и из меню. */
export const Route = createFileRoute("/_auth/_shell/courses/")({
  loader: ({ context }) => context.queryClient.ensureQueryData(coursesQuery),
  component: CoursesPage,
});

function CoursesPage() {
  const { data: courses } = useSuspenseQuery(coursesQuery);
  const choose = useUpdateUser();
  const navigate = useNavigate();
  const hasCurrent = courses.some((c) => c.current);

  // Открываем курс и запоминаем его как последний, чтобы при входе вернуть пользователя туда же.
  const open = (course: CourseSummary) => {
    const go = () => void navigate({ to: "/courses/$courseId", params: { courseId: course.id } });
    if (course.current) go();
    else choose.mutate({ current_course_id: course.id }, { onSuccess: go });
  };

  return (
    <div className="grid gap-6" data-testid="courses">
      <div className="grid gap-1">
        <h1 className="text-2xl font-semibold">{hasCurrent ? "Курсы" : "Выберите курс"}</h1>
        <p className="text-muted-foreground">
          {hasCurrent
            ? "Можно перейти на другой курс: прогресс в каждом сохраняется."
            : "С него начнётся ваш путь. Сменить курс можно в любой момент в меню «Курсы»."}
        </p>
      </div>

      {choose.isError && <ErrorMessage>{errorText(choose.error, "Не удалось выбрать курс")}</ErrorMessage>}
      {courses.length === 0 && <p className="text-muted-foreground">Пока нет опубликованных курсов.</p>}

      <div className="grid gap-4 sm:grid-cols-2">
        {courses.map((course) => {
          const percent = course.lessons_total ? Math.round((course.lessons_completed / course.lessons_total) * 100) : 0;
          const started = course.lessons_completed > 0;
          return (
            <Card
              key={course.id}
              data-testid="course-card"
              data-course={course.slug}
              className={cn(course.current && "ring-2 ring-primary")}
            >
              <CardHeader>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex size-12 shrink-0 items-center justify-center rounded-xl border-b-4 border-primary-shadow bg-primary text-primary-foreground">
                    <GraduationCap className="size-6" aria-hidden />
                  </div>
                  {course.current && (
                    <Badge>
                      <Check aria-hidden />
                      Текущий
                    </Badge>
                  )}
                </div>
                <CardTitle className="pt-2 text-lg">{course.title}</CardTitle>
                {course.description && <CardDescription>{course.description}</CardDescription>}
              </CardHeader>
              <CardContent className="mt-auto grid gap-1.5">
                <div className="flex justify-between text-sm">
                  <span className="text-muted-foreground">Пройдено уроков</span>
                  <span className="font-medium tabular-nums">
                    {course.lessons_completed}/{course.lessons_total}
                  </span>
                </div>
                <Progress value={percent} className="h-2" aria-label={`Прогресс курса «${course.title}»`} />
              </CardContent>
              <CardFooter>
                <Button
                  size="lg"
                  className="w-full"
                  variant={course.current ? "default" : "outline"}
                  disabled={choose.isPending}
                  aria-label={`${course.current || started ? "Продолжить" : "Начать"}: ${course.title}`}
                  onClick={() => open(course)}
                >
                  {course.current || started ? "Продолжить" : "Начать"}
                  <ArrowRight data-icon="inline-end" aria-hidden />
                </Button>
              </CardFooter>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
