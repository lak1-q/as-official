/** Запросы к серверу для TanStack Query: ключи и загрузчики в одном месте. */
import { queryOptions } from "@tanstack/react-query";
import { api, ApiError, tokenStore } from "./api";
import type { AdminCourse, AdminCourseExercise, AdminLessonFull, Course, CourseSummary, Leaderboard, Metrics, Progress, Summary, User } from "./types";

/** Текущий пользователь или null, если не вошли (нет токена или он больше не действует). */
export const meQuery = queryOptions({
  queryKey: ["me"],
  queryFn: async (): Promise<User | null> => {
    if (!tokenStore.get()) return null;
    try {
      return await api<User>("/me");
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return null;
      throw error;
    }
  },
  staleTime: Infinity,
});

export const summaryQuery = queryOptions({
  queryKey: ["summary"],
  queryFn: () => api<Summary>("/summary"),
});

export const leaderboardQuery = queryOptions({
  queryKey: ["leaderboard"],
  queryFn: () => api<Leaderboard>("/leaderboard"),
});

export const coursesQuery = queryOptions({
  queryKey: ["courses"],
  queryFn: () => api<CourseSummary[]>("/courses"),
});

/** Путь курса. */
export const courseQuery = (id: number) =>
  queryOptions({
    queryKey: ["course", id],
    queryFn: () => api<Course>(`/courses/${id}`),
  });

/** Прогресс в курсе (XP и серия — общие). */
export const progressQuery = (id: number) =>
  queryOptions({
    queryKey: ["progress", id],
    queryFn: () => api<Progress>(`/courses/${id}/progress`),
  });

export const adminContentQuery = queryOptions({
  queryKey: ["admin", "content"],
  queryFn: () => api<{ courses: AdminCourse[] }>("/admin/content").then((d) => d.courses),
});

/** Все задания курса — для вкладки «Вопросы» в админке. */
export const adminCourseExercisesQuery = (courseId: number) =>
  queryOptions({
    queryKey: ["admin", "course-exercises", courseId],
    queryFn: () => api<AdminCourseExercise[]>(`/admin/courses/${courseId}/exercises`),
  });

export const adminMetricsQuery = queryOptions({
  queryKey: ["admin", "metrics"],
  queryFn: () => api<Metrics>("/admin/metrics"),
});

export const adminLessonQuery = (id: number) =>
  queryOptions({
    queryKey: ["admin", "lesson", id],
    queryFn: () => api<AdminLessonFull>(`/admin/lessons/${id}`),
  });
