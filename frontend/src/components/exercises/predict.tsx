import { cn } from "cn";
import { useState } from "react";
import { CodeEditor } from "@/components/code/code-editor";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { PredictPayload } from "@/lib/types";
import type { ExerciseProps } from "./types";

/** «Что напечатает программа?»: код только для чтения и поле для ответа. */
export function Predict({ payload, locked, result, onChange }: ExerciseProps<PredictPayload>) {
  const [output, setOutput] = useState("");

  const update = (value: string) => {
    setOutput(value);
    onChange(value.trim() ? { output: value } : null);
  };

  return (
    <div className="grid gap-4">
      <CodeEditor value={payload.code} readOnly label="Код программы" minHeight="0" />
      <div className="grid gap-1.5">
        <Label htmlFor="predict-output">Что появится на экране</Label>
        <Textarea
          id="predict-output"
          rows={Math.max(2, payload.code.split("\n").length)}
          spellCheck={false}
          placeholder="Каждая строка вывода — на своей строке"
          className={cn(
            "font-mono text-sm",
            result?.correct === true && "border-success bg-success/10",
            result?.correct === false && "border-destructive bg-destructive/10",
          )}
          value={output}
          disabled={locked}
          onChange={(e) => update(e.target.value)}
        />
      </div>
    </div>
  );
}
