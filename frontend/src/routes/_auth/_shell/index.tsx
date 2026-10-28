import { createFileRoute, redirect } from "@tanstack/react-router";

/** Главная: в последний открытый курс, а если его нет — к списку курсов. */
export const Route = createFileRoute("/_auth/_shell/")({
  beforeLoad: ({ context }) => {
    const courseId = context.user.current_course_id;
    if (courseId) throw redirect({ to: "/courses/$courseId", params: { courseId } });
    throw redirect({ to: "/courses" });
  },
});
