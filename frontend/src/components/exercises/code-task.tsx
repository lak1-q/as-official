import { Play } from "lucide-react";
import { useEffect, useState } from "react";
import { CodeEditor } from "@/components/code/code-editor";
import { RunOutput } from "@/components/code/run-output";
import { ErrorMessage } from "@/components/page-state";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { errorText } from "@/lib/api";
import { describeExample, useRunCode } from "@/lib/code";
import type { CodePayload } from "@/lib/types";
import type { ExerciseProps } from "./types";

/** «Напишите код»: редактор, примеры, запуск на сервере. Проверку тестами запускает страница урока. */
export function CodeTask({ payload, locked, onChange }: ExerciseProps<CodePayload>) {
  const [code, setCode] = useState(payload.starter);
  const [stdin, setStdin] = useState(payload.examples[0]?.stdin ?? "");
  const run = useRunCode();

  useEffect(() => {
    onChange(code.trim() ? { code } : null);
  }, [code, onChange]);

  return (
    <div className="grid gap-4" data-testid="code-task">
      {payload.examples.length > 0 && (
        <div className="grid gap-1.5">
          <div className="text-sm font-semibold">{payload.examples.length > 1 ? "Примеры" : "Пример"}</div>
          {payload.mode === "function" ? (
            <ul className="grid gap-1 rounded-xl border bg-muted/40 p-3 font-mono text-sm">
              {payload.examples.map((example, i) => {
                const { call, result } = describeExample(example, payload.function);
                return (
                  <li key={i} className="whitespace-pre-wrap">
                    {call} <span className="text-muted-foreground">→</span> {result}
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2">
              {payload.examples.map((example, i) => (
                <div key={i} className="contents">
                  <div className="rounded-xl border bg-muted/40 p-3">
                    <div className="text-xs text-muted-foreground">Ввод</div>
                    <pre className="font-mono text-sm whitespace-pre-wrap">{example.stdin?.trimEnd() || "(нет)"}</pre>
                  </div>
                  <div className="rounded-xl border bg-muted/40 p-3">
                    <div className="text-xs text-muted-foreground">Вывод</div>
                    <pre className="font-mono text-sm whitespace-pre-wrap">{example.stdout}</pre>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <CodeEditor value={code} onChange={setCode} readOnly={locked} label="Ваш код" minHeight="10rem" />

      <div className="grid gap-2">
        {payload.mode === "io" && (
          <div className="grid gap-1.5">
            <Label htmlFor="run-stdin">Ввод для запуска</Label>
            <Textarea
              id="run-stdin"
              rows={2}
              className="font-mono text-sm"
              value={stdin}
              onChange={(e) => setStdin(e.target.value)}
              disabled={locked}
            />
          </div>
        )}
        <Button
          type="button"
          variant="outline"
          className="justify-self-start"
          disabled={locked || run.isPending || !code.trim()}
          onClick={() => run.mutate({ code, stdin })}
        >
          <Play aria-hidden />
          {run.isPending ? "Выполняется…" : "Запустить"}
        </Button>
        {run.isError && <ErrorMessage>{errorText(run.error, "Не удалось запустить код")}</ErrorMessage>}
        {run.data && <RunOutput result={run.data} />}
      </div>
    </div>
  );
}
