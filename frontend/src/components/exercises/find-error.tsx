import { useState } from "react";
import { SchemeView, type SlotMark } from "@/components/scheme-view";
import type { FindErrorPayload, Scheme } from "@/lib/types";
import { OptionButton, optionState } from "./option-button";
import type { ExerciseProps } from "./types";

export function FindError({ payload, locked, result, onChange }: ExerciseProps<FindErrorPayload>) {
  const [target, setTarget] = useState<string | null>(null);

  const pick = (id: string) => {
    if (locked) return;
    setTarget(id);
    onChange({ target: id });
  };

  if (payload.items) {
    return (
      <div className="grid gap-2.5" role="radiogroup" data-testid="options">
        {payload.items.map((item, index) => (
          <OptionButton
            key={item.id}
            role="radio"
            aria-checked={target === item.id}
            index={index + 1}
            state={optionState(target === item.id, result)}
            disabled={locked && target !== item.id}
            onClick={() => pick(item.id)}
          >
            {item.text}
          </OptionButton>
        ))}
      </div>
    );
  }

  const scheme = payload as Scheme;
  const marks: Record<string, SlotMark> = {};
  if (target && result) marks[target] = result.correct ? "ok" : "bad";
  return (
    <div className="grid gap-3">
      <SchemeView
        scheme={scheme}
        values={{}}
        fixed={scheme.filled ?? {}}
        activeSlot={target}
        marks={marks}
        onSlotClick={pick}
        label="Схема с ошибкой"
      />
      <p className="text-sm text-muted-foreground">Коснитесь элемента схемы, в котором допущена ошибка.</p>
    </div>
  );
}
