import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link, Outlet, redirect } from "@tanstack/react-router";
import { ArrowLeft, ChartColumn, Route as PathIcon } from "lucide-react";
import { coursesQuery } from "@/lib/queries";

/** Курс: заголовок и вкладки «Путь» и «Прогресс». */
export const Route = createFileRoute("/_auth/_shell/courses/$courseId")({
  params: {
    parse: ({ courseId }) => ({ courseId: Number(courseId) }),
    stringify: ({ courseId }) => ({ courseId: String(courseId) }),
  },
  loader: async ({ context, params }) => {
    const courses = await context.queryClient.ensureQueryData(coursesQuery);
    // Курса нет или он снят с публикации — возвращаем к списку.
    if (!courses.some((c) => c.id === params.courseId)) throw redirect({ to: "/courses" });
  },
  component: CourseLayout,
});

const TAB =
  "flex flex-1 items-center justify-center gap-2 rounded-md px-3 py-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground data-[status=active]:bg-background data-[status=active]:text-foreground data-[status=active]:shadow-sm";

function CourseLayout() {
  const { courseId } = Route.useParams();
  const { data: courses } = useSuspenseQuery(coursesQuery);
  const course = courses.find((c) => c.id === courseId);

  return (
    <div className="grid gap-6">
      <div className="grid gap-3">
        <Link
          to="/courses"
          className="flex items-center gap-1.5 justify-self-start text-sm text-muted-foreground transition-colors hover:text-foreground"
        >
          <ArrowLeft className="size-4" aria-hidden />
          Все курсы
        </Link>
        <h1 className="text-2xl font-semibold" data-testid="course-title">
          {course?.title}
        </h1>
        <nav aria-label="Разделы курса" className="flex rounded-lg bg-muted p-1">
          <Link to="/courses/$courseId" params={{ courseId }} activeOptions={{ exact: true }} className={TAB}>
            <PathIcon className="size-4" aria-hidden />
            Путь
          </Link>
          <Link to="/courses/$courseId/progress" params={{ courseId }} className={TAB}>
            <ChartColumn className="size-4" aria-hidden />
            Прогресс
          </Link>
        </nav>
      </div>
      <Outlet />
    </div>
  );
}
