import { useState } from "react";
import SchemeView, { type SlotMark } from "../components/SchemeView";
import type { FindErrorPayload, Scheme } from "../types";
import type { ExerciseProps } from "./types";

export default function FindError({ payload, locked, result, onChange }: ExerciseProps<FindErrorPayload>) {
  const [target, setTarget] = useState<string | null>(null);

  const pick = (id: string) => {
    if (locked) return;
    setTarget(id);
    onChange({ target: id });
  };
  const resultClass = result ? (result.correct ? "ok" : "bad") : "";

  if (payload.items) {
    return (
      <div className="options" role="radiogroup">
        {payload.items.map((item, index) => (
          <button
            key={item.id}
            type="button"
            role="radio"
            aria-checked={target === item.id}
            className={`option ${target === item.id ? `selected ${resultClass}` : ""}`}
            disabled={locked && target !== item.id}
            onClick={() => pick(item.id)}
          >
            <span className="option-key">{index + 1}</span>
            <span>{item.text}</span>
          </button>
        ))}
      </div>
    );
  }

  const scheme = payload as Scheme;
  const marks: Record<string, SlotMark> = {};
  if (target && result) marks[target] = result.correct ? "ok" : "bad";
  return (
    <div className="build">
      <SchemeView
        scheme={scheme}
        values={{}}
        fixed={scheme.filled ?? {}}
        activeSlot={target}
        marks={marks}
        onSlotClick={pick}
        label="Схема с ошибкой"
      />
      <p className="hint">Коснитесь элемента схемы, в котором допущена ошибка.</p>
    </div>
  );
}
