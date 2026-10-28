import { useEffect, useState } from "react";
import type { OrderingPayload } from "@/lib/types";
import { OptionButton } from "./option-button";
import type { ExerciseProps } from "./types";

export function Ordering({ payload, locked, result, onChange }: ExerciseProps<OrderingPayload>) {
  const [chosen, setChosen] = useState<string[]>([]);
  const pool = payload.items.filter((item) => !chosen.includes(item));

  useEffect(() => {
    onChange(chosen.length === payload.items.length ? { order: chosen } : null);
  }, [chosen, payload.items.length, onChange]);

  const state = result ? (result.correct ? "ok" : "bad") : "selected";

  return (
    <div className="grid gap-4">
      <ol className="grid min-h-16 gap-2.5 rounded-xl border-2 border-dashed p-2.5" aria-label="Ваш порядок">
        {chosen.map((item, index) => (
          <li key={item}>
            <OptionButton
              index={index + 1}
              state={state}
              disabled={locked}
              onClick={() => setChosen((c) => c.filter((x) => x !== item))}
            >
              {item}
            </OptionButton>
          </li>
        ))}
        {chosen.length === 0 && (
          <li className="self-center text-center text-sm text-muted-foreground">Нажимайте на шаги ниже в нужном порядке</li>
        )}
      </ol>
      <div className="grid gap-2.5" aria-label="Шаги" data-testid="ordering-pool">
        {pool.map((item) => (
          <OptionButton key={item} disabled={locked} onClick={() => setChosen((c) => [...c, item])}>
            {item}
          </OptionButton>
        ))}
      </div>
    </div>
  );
}
