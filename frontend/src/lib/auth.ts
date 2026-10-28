import { type QueryClient, useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { api, tokenStore } from "./api";
import { coursesQuery, meQuery, summaryQuery } from "./queries";
import type { User } from "./types";

type AuthResponse = { token: string; user: User };

/** Пользователь внутри защищённых маршрутов: их beforeLoad уже убедился, что он есть. */
export function useUser(): User {
  const { data } = useSuspenseQuery(meQuery);
  if (!data) throw new Error("useUser вне защищённого маршрута");
  return data;
}

type Credentials = { mode: "login" | "register"; email: string; password: string; goal: number };

export function useSignIn() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ mode, email, password, goal }: Credentials) =>
      mode === "login"
        ? api<AuthResponse>("/auth/login", { method: "POST", body: { email, password } })
        : api<AuthResponse>("/auth/register", {
            method: "POST",
            body: {
              email,
              password,
              daily_goal_minutes: goal,
              timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
            },
          }),
    onSuccess: (data) => {
      tokenStore.set(data.token);
      queryClient.removeQueries();
      queryClient.setQueryData(meQuery.queryKey, data.user);
    },
  });
}

/** Сбрасывает сессию и все данные прежнего пользователя. */
export function signOut(queryClient: QueryClient) {
  tokenStore.clear();
  queryClient.removeQueries();
  queryClient.setQueryData(meQuery.queryKey, null);
}

export function useUpdateUser() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (
      patch: Partial<Pick<User, "daily_goal_minutes" | "reminder_enabled" | "reminder_time" | "timezone" | "current_course_id">>,
    ) => api<User>("/me", { method: "PATCH", body: patch }),
    onSuccess: (user, patch) => {
      queryClient.setQueryData(meQuery.queryKey, user);
      // Цель на день показывается на главной.
      if (patch.daily_goal_minutes !== undefined) queryClient.removeQueries({ queryKey: summaryQuery.queryKey });
      // Сменился последний открытый курс — отметка «текущий» в списке курсов устарела.
      if (patch.current_course_id !== undefined) queryClient.removeQueries({ queryKey: coursesQuery.queryKey });
    },
  });
}

/** Смена пароля: сервер завершает прежние сессии и выдаёт этой вкладке новый токен. */
export function useChangePassword() {
  return useMutation({
    mutationFn: (body: { current_password: string; new_password: string }) =>
      api<{ token: string }>("/me/password", { method: "POST", body }),
    onSuccess: ({ token }) => tokenStore.set(token),
  });
}
