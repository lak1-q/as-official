import { cn } from "cn";
import { CircleCheck, CircleX, EyeOff } from "lucide-react";
import type { CodeDetails } from "@/lib/types";

/** Результаты тестов задачи на код. */
export function TestResults({ details }: { details: CodeDetails }) {
  const passed = details.tests.filter((t) => t.ok).length;
  return (
    <div className="grid gap-2" data-testid="test-results">
      <div className={cn("text-sm font-semibold", details.passed ? "text-success" : "text-destructive")}>
        Тесты: пройдено {passed} из {details.tests.length}
      </div>
      <ul className="grid gap-1.5">
        {details.tests.map((test, i) => (
          <li
            key={i}
            className={cn(
              "grid gap-1 rounded-lg border p-2.5 text-sm",
              test.ok ? "border-success/30 bg-success/5" : "border-destructive/30 bg-destructive/5",
            )}
          >
            <div className="flex items-center gap-2 font-medium">
              {test.ok ? (
                <CircleCheck className="size-4 shrink-0 text-success" aria-label="пройден" />
              ) : (
                <CircleX className="size-4 shrink-0 text-destructive" aria-label="не пройден" />
              )}
              {test.hidden ? (
                <span className="flex items-center gap-1 text-muted-foreground">
                  <EyeOff className="size-3.5" aria-hidden /> Скрытый тест {i + 1}
                </span>
              ) : (
                <code className="font-mono break-all whitespace-pre-wrap">{test.input || "(пустой ввод)"}</code>
              )}
            </div>
            {!test.hidden && !test.ok && (
              <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 pl-6 font-mono text-xs">
                <dt className="text-muted-foreground">ожидалось</dt>
                <dd className="whitespace-pre-wrap">{test.expected}</dd>
                {test.got != null && (
                  <>
                    <dt className="text-muted-foreground">получено</dt>
                    <dd className="whitespace-pre-wrap">{test.got || "(пусто)"}</dd>
                  </>
                )}
              </dl>
            )}
            {test.error && <p className="pl-6 font-mono text-xs text-destructive">{test.error}</p>}
          </li>
        ))}
      </ul>
      {details.stdout && (
        <details className="text-sm">
          <summary className="cursor-pointer text-muted-foreground">Что напечатало решение</summary>
          <pre className="mt-1 overflow-x-auto rounded-lg bg-muted/40 p-2 font-mono text-xs whitespace-pre-wrap">{details.stdout}</pre>
        </details>
      )}
    </div>
  );
}
