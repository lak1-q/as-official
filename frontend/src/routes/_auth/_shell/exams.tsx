import { createFileRoute } from "@tanstack/react-router";
import { GraduationCap } from "lucide-react";

/** Подготовка к экзаменам — раздел в разработке. */
export const Route = createFileRoute("/_auth/_shell/exams")({
  component: ExamsPage,
});

function ExamsPage() {
  return (
    <div className="grid gap-6" data-testid="exams">
      <h1 className="text-2xl font-semibold">Подготовка к экзаменам</h1>
      <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed px-6 py-16 text-center">
        <GraduationCap className="size-12 text-primary" aria-hidden />
        <p className="text-xl font-semibold">Скоро будет</p>
      </div>
    </div>
  );
}
