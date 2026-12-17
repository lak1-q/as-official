import { useState } from "react";
import type { ChoicePayload } from "@/lib/types";
import { OptionButton, optionState } from "./option-button";
import type { ExerciseProps } from "./types";

export function Choice({ payload, locked, result, onChange, initial }: ExerciseProps<ChoicePayload>) {
  const [selected, setSelected] = useState<string | null>(typeof initial?.choice === "string" ? initial.choice : null);

  const pick = (option: string) => {
    if (locked) return;
    setSelected(option);
    onChange({ choice: option });
  };

  return (
    <div className="grid gap-2.5" role="radiogroup" data-testid="options">
      {payload.options.map((option, index) => {
        const isSelected = selected === option;
        return (
          <OptionButton
            key={option}
            role="radio"
            aria-checked={isSelected}
            index={index + 1}
            state={optionState(isSelected, result)}
            disabled={locked && !isSelected}
            onClick={() => pick(option)}
          >
            {option}
          </OptionButton>
        );
      })}
    </div>
  );
}
