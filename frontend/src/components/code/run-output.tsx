import { cn } from "cn";
import { Clock, TriangleAlert } from "lucide-react";
import type { RunResult } from "@/lib/types";

/** Вывод программы после запуска: stdout, ошибки, таймаут. */
export function RunOutput({ result }: { result: RunResult }) {
  const failed = result.timed_out || (result.exit_code ?? 0) !== 0;
  return (
    <div className="grid gap-2 rounded-xl border bg-muted/40 p-3 text-sm" data-testid="run-output">
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <span className={cn("font-semibold", failed ? "text-destructive" : "text-success")}>
          {result.timed_out ? "Превышено время" : failed ? `Ошибка (код ${result.exit_code})` : "Выполнено"}
        </span>
        <span className="flex items-center gap-1">
          <Clock className="size-3" aria-hidden />
          {result.duration_ms} мс
        </span>
      </div>
      {result.stdout && <pre className="overflow-x-auto font-mono whitespace-pre-wrap">{result.stdout}</pre>}
      {!result.stdout && !result.stderr && !result.timed_out && <p className="text-muted-foreground">Программа ничего не вывела.</p>}
      {result.stderr && (
        <pre className="overflow-x-auto font-mono whitespace-pre-wrap text-destructive">{result.stderr}</pre>
      )}
      {result.timed_out && (
        <p className="flex items-center gap-1 text-destructive">
          <TriangleAlert className="size-4" aria-hidden />
          Программа работала дольше нескольких секунд и была остановлена. Проверьте, не зациклилась ли она.
        </p>
      )}
      {result.truncated && <p className="text-xs text-muted-foreground">Вывод слишком длинный и обрезан.</p>}
    </div>
  );
}
