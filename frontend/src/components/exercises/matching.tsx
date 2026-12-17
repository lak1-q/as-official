import { useEffect, useState } from "react";
import type { MatchingPayload } from "@/lib/types";
import { OptionButton, PAIR_COLORS, type OptionState } from "./option-button";
import type { ExerciseProps } from "./types";

export function Matching({ payload, locked, result, onChange, initial }: ExerciseProps<MatchingPayload>) {
  const [pairs, setPairs] = useState<Record<string, string>>(() => (initial?.pairs as Record<string, string> | undefined) ?? {});
  const [order, setOrder] = useState<string[]>(() => Object.keys(pairs)); // порядок создания пар — для цвета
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
    const owner = ownerOf(right);
    if (owner) {
      unpair(owner);
      return;
    }
    if (!activeLeft) return;
    setPairs((p) => ({ ...p, [activeLeft]: right }));
    setOrder((o) => [...o, activeLeft]);
    setActiveLeft(null);
  };

  const ownerOf = (right: string) => Object.keys(pairs).find((l) => pairs[l] === right);
  const colorOf = (left: string | undefined) => {
    const index = left ? order.indexOf(left) : -1;
    return index >= 0 ? PAIR_COLORS[index % PAIR_COLORS.length] : undefined;
  };
  // После проверки все пары подсвечиваются результатом, до проверки — своим цветом.
  const paired = (left: string | undefined): OptionState | undefined =>
    left && result ? (result.correct ? "ok" : "bad") : undefined;

  return (
    <div className="grid grid-cols-2 gap-3">
      <div className="grid content-start gap-2.5" data-testid="matching-left">
        {payload.left.map((left) => {
          const isPaired = left in pairs;
          return (
            <OptionButton
              key={left}
              state={paired(isPaired ? left : undefined) ?? (activeLeft === left ? "selected" : "idle")}
              className={result ? undefined : colorOf(left)}
              aria-pressed={activeLeft === left}
              onClick={() => tapLeft(left)}
            >
              {left}
            </OptionButton>
          );
        })}
      </div>
      <div className="grid content-start gap-2.5" data-testid="matching-right">
        {payload.right.map((right) => {
          const owner = ownerOf(right);
          return (
            <OptionButton
              key={right}
              state={paired(owner) ?? "idle"}
              className={result ? undefined : colorOf(owner)}
              onClick={() => tapRight(right)}
            >
              {right}
            </OptionButton>
          );
        })}
      </div>
    </div>
  );
}
