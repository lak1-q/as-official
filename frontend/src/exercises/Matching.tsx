import { useEffect, useState } from "react";
import type { MatchingPayload } from "../types";
import type { ExerciseProps } from "./types";

export default function Matching({ payload, locked, result, onChange }: ExerciseProps<MatchingPayload>) {
  const [pairs, setPairs] = useState<Record<string, string>>({});
  const [order, setOrder] = useState<string[]>([]); // порядок создания пар — для цвета
  const [activeLeft, setActiveLeft] = useState<string | null>(null);

  useEffect(() => {
    onChange(Object.keys(pairs).length === payload.left.length ? { pairs } : null);
  }, [pairs, payload.left.length, onChange]);

  const unpair = (left: string) => {
    setPairs(({ [left]: _removed, ...rest }) => rest);
    setOrder((o) => o.filter((l) => l !== left));
  };

  const tapLeft = (left: string) => {
    if (locked) return;
    if (left in pairs) {
      unpair(left);
      setActiveLeft(left);
    } else {
      setActiveLeft(left === activeLeft ? null : left);
    }
  };

  const tapRight = (right: string) => {
    if (locked) return;
    const owner = Object.keys(pairs).find((l) => pairs[l] === right);
    if (owner) {
      unpair(owner);
      return;
    }
    if (!activeLeft) return;
    setPairs((p) => ({ ...p, [activeLeft]: right }));
    setOrder((o) => [...o, activeLeft]);
    setActiveLeft(null);
  };

  const colorOf = (left: string | undefined) => {
    const index = left ? order.indexOf(left) : -1;
    return index >= 0 ? `pair-${index % 6}` : "";
  };
  const resultClass = result ? (result.correct ? "ok" : "bad") : "";

  return (
    <div className="matching">
      <div className="matching-col">
        {payload.left.map((left) => (
          <button
            key={left}
            type="button"
            className={`option ${colorOf(left)} ${activeLeft === left ? "selected" : ""} ${left in pairs ? resultClass : ""}`}
            onClick={() => tapLeft(left)}
          >
            {left}
          </button>
        ))}
      </div>
      <div className="matching-col">
        {payload.right.map((right) => {
          const owner = Object.keys(pairs).find((l) => pairs[l] === right);
          return (
            <button
              key={right}
              type="button"
              className={`option ${colorOf(owner)} ${owner ? resultClass : ""}`}
              onClick={() => tapRight(right)}
            >
              {right}
            </button>
          );
        })}
      </div>
    </div>
  );
}
