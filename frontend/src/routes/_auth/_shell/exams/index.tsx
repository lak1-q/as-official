import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, ClipboardCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { examsQuery } from "@/lib/exams";

/** Подготовка к экзаменам: по курсу тестов на каждый предмет. */
export const Route = createFileRoute("/_auth/_shell/exams/")({
  loader: ({ context }) => context.queryClient.ensureQueryData(examsQuery),
  component: ExamsPage,
});

function ExamsPage() {
  const { data: courses } = useSuspenseQuery(examsQuery);

  return (
    <div className="grid gap-6" data-testid="exams">
      <div className="grid gap-1">
        <h1 className="text-2xl font-semibold">Подготовка к экзаменам</h1>
        <p className="text-muted-foreground">
          Короткие тесты по каждому вопросу экзамена и итоговые тесты по всему предмету. Тест сдан, если верно от 80 % ответов.
        </p>
      </div>

      {courses.length === 0 && <p className="text-muted-foreground">Пока нет тестов к экзаменам.</p>}

      <div className="grid gap-4 sm:grid-cols-2">
        {courses.map((course) => {
          const percent = course.tests_total ? Math.round((course.tests_passed / course.tests_total) * 100) : 0;
          return (
            <Card key={course.id} data-testid="exam-course-card" data-course={course.slug}>
              <CardHeader>
                <div className="flex size-12 shrink-0 items-center justify-center rounded-xl border-b-4 border-primary-shadow bg-primary text-primary-foreground">
                  <ClipboardCheck className="size-6" aria-hidden />
                </div>
                <CardTitle className="pt-2 text-lg">{course.title}</CardTitle>
                {course.description && <CardDescription>{course.description}</CardDescription>}
              </CardHeader>
              <CardContent className="mt-auto grid gap-1.5">
                <div className="flex justify-between text-sm">
                  <span className="text-muted-foreground">Сдано тестов</span>
                  <span className="font-medium tabular-nums">
                    {course.tests_passed}/{course.tests_total}
                  </span>
                </div>
                <Progress value={percent} className="h-2" aria-label={`Сдано тестов по предмету «${course.title}»`} />
              </CardContent>
              <CardFooter>
                <Button size="lg" className="w-full" variant={course.tests_passed > 0 ? "default" : "outline"} asChild>
                  <Link to="/exams/$courseId" params={{ courseId: course.id }} aria-label={`Открыть тесты: ${course.title}`}>
                    {course.tests_passed > 0 ? "Продолжить" : "Открыть"}
                    <ArrowRight data-icon="inline-end" aria-hidden />
                  </Link>
                </Button>
              </CardFooter>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
