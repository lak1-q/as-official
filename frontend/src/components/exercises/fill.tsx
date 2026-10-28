import { cn } from "cn";
import { Fragment, useEffect, useState } from "react";
import type { FillPayload } from "@/lib/types";
import type { ExerciseProps } from "./types";

const BLANK = "___";

/** «Заполните пропуски»: код с полями ввода на месте ___. */
export function Fill({ payload, locked, result, onChange }: ExerciseProps<FillPayload>) {
  const parts = payload.code.split(BLANK);
  const [values, setValues] = useState<string[]>(() => Array(parts.length - 1).fill(""));

  useEffect(() => {
    onChange(values.every((v) => v.trim()) ? { blanks: values } : null);
  }, [values, onChange]);

  return (
    <pre className="overflow-x-auto rounded-xl border bg-muted/40 p-4 font-mono text-sm leading-8" data-testid="fill-code">
      {parts.map((part, i) => (
        <Fragment key={i}>
          {part}
          {i < parts.length - 1 && (
            <input
              aria-label={`Пропуск ${i + 1}`}
              spellCheck={false}
              autoCapitalize="off"
              autoComplete="off"
              disabled={locked}
              value={values[i]}
              onChange={(e) => setValues((v) => v.map((x, j) => (j === i ? e.target.value : x)))}
              style={{ width: `${Math.max(4, values[i].length + 1)}ch` }}
              className={cn(
                "mx-0.5 rounded-md border-2 border-dashed border-primary/50 bg-background px-1 font-mono outline-none focus:border-solid focus:border-primary",
                result?.correct === true && "border-solid border-success bg-success/10",
                result?.correct === false && "border-solid border-destructive bg-destructive/10",
              )}
            />
          )}
        </Fragment>
      ))}
    </pre>
  );
}
