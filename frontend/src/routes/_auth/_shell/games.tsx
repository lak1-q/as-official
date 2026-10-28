import { createFileRoute } from "@tanstack/react-router";
import { Gamepad2 } from "lucide-react";

/** Игры — раздел в разработке. */
export const Route = createFileRoute("/_auth/_shell/games")({
  component: GamesPage,
});

function GamesPage() {
  return (
    <div className="grid gap-6" data-testid="games">
      <h1 className="text-2xl font-semibold">Игры</h1>
      <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed px-6 py-16 text-center">
        <Gamepad2 className="size-12 text-primary" aria-hidden />
        <p className="text-xl font-semibold">Скоро будет</p>
      </div>
    </div>
  );
}
