import { useState } from "react";
import type { ChoicePayload } from "../types";
import type { ExerciseProps } from "./types";

export default function Choice({ payload, locked, result, onChange }: ExerciseProps<ChoicePayload>) {
  const [selected, setSelected] = useState<string | null>(null);

  const pick = (option: string) => {
    if (locked) return;
    setSelected(option);
    onChange({ choice: option });
  };

  return (
    <div className="options" role="radiogroup">
      {payload.options.map((option, index) => {
        const isSelected = selected === option;
        const state = isSelected && result ? (result.correct ? "ok" : "bad") : "";
        return (
          <button
            key={option}
            type="button"
            role="radio"
            aria-checked={isSelected}
            className={`option ${isSelected ? "selected" : ""} ${state}`}
            onClick={() => pick(option)}
            disabled={locked && !isSelected}
          >
            <span className="option-key">{index + 1}</span>
            <span>{option}</span>
          </button>
        );
      })}
    </div>
  );
}
