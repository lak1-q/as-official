import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";

/** Раздел только для администраторов: остальных возвращаем на путь курса. */
export const Route = createFileRoute("/_auth/_shell/admin")({
  beforeLoad: ({ context }) => {
    if (!context.user.is_admin) throw redirect({ to: "/" });
  },
  component: Outlet,
});
