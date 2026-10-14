import { useEffect, useState } from "react";
import type { OrderingPayload } from "../types";
import type { ExerciseProps } from "./types";

export default function Ordering({ payload, locked, result, onChange }: ExerciseProps<OrderingPayload>) {
  const [chosen, setChosen] = useState<string[]>([]);
  const pool = payload.items.filter((item) => !chosen.includes(item));

  useEffect(() => {
    onChange(chosen.length === payload.items.length ? { order: chosen } : null);
  }, [chosen, payload.items.length, onChange]);

  const resultClass = result ? (result.correct ? "ok" : "bad") : "";

  return (
    <div className="ordering">
      <ol className="ordering-answer" aria-label="Ваш порядок">
        {chosen.map((item, index) => (
          <li key={item}>
            <button type="button" className={`option ${resultClass}`} disabled={locked} onClick={() => setChosen((c) => c.filter((x) => x !== item))}>
              <span className="option-key">{index + 1}</span>
              <span>{item}</span>
            </button>
          </li>
        ))}
        {chosen.length === 0 && <li className="ordering-hint">Нажимайте на шаги ниже в нужном порядке</li>}
      </ol>
      <div className="ordering-pool" aria-label="Шаги">
        {pool.map((item) => (
          <button key={item} type="button" className="option" disabled={locked} onClick={() => setChosen((c) => [...c, item])}>
            {item}
          </button>
        ))}
      </div>
    </div>
  );
}
