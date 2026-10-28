import { useMutation, useQuery } from "@tanstack/react-query";
import { cn } from "cn";
import { ChevronLeft, ChevronRight, CircleCheck, CircleX, Eye, EyeOff, RotateCcw } from "lucide-react";
import { useState } from "react";
import { TestResults } from "@/components/code/test-results";
import { ExerciseView } from "@/components/exercises/exercise-view";
import { ErrorMessage, Loading } from "@/components/page-state";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { api, errorText } from "@/lib/api";
import type { Answer, CodeDetails, Exercise } from "@/lib/types";

type Preview = { id: number; type: Exercise["type"]; payload: Exercise["payload"]; correct_answer: string; explanation: string };
type CheckResult = { correct: boolean; details: CodeDetails | null; correct_answer: string; explanation: string };

/** Задание в списке просмотра; caption — где оно в курсе (раздел, урок). */
export type PreviewItem = { id: number; caption?: string };

type Props = {
  exercises: PreviewItem[];
  /** Позиция открытого задания в списке; null — окно закрыто. */
  index: number | null;
  onIndexChange: (index: number | null) => void;
};

/** Просмотр задания глазами ученика: можно решить и проверить, попытки и статистика не создаются. */
export function ExercisePreview({ exercises, index, onIndexChange }: Props) {
  const exercise = index === null ? undefined : exercises[index];
  return (
    <Dialog open={exercise !== undefined} onOpenChange={(open) => !open && onIndexChange(null)}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl" data-testid="exercise-preview">
        {exercise && index !== null && (
          <>
            <DialogHeader>
              <DialogTitle>
                Задание {index + 1} из {exercises.length}
              </DialogTitle>
              <DialogDescription>
                {exercise.caption && (
                  <span className="block font-medium text-foreground" data-testid="preview-caption">
                    {exercise.caption}
                  </span>
                )}
                Так задание видит ученик. Ответы здесь не попадают в статистику.
              </DialogDescription>
            </DialogHeader>
            {/* key: при переходе к другому заданию состояние решения сбрасывается */}
            <PreviewBody key={exercise.id} exerciseId={exercise.id} />
            <div className="flex items-center justify-between gap-2 border-t pt-3">
              <Button variant="outline" size="sm" disabled={index === 0} onClick={() => onIndexChange(index - 1)}>
                <ChevronLeft aria-hidden />
                Предыдущее
              </Button>
              <Button variant="outline" size="sm" disabled={index === exercises.length - 1} onClick={() => onIndexChange(index + 1)}>
                Следующее
                <ChevronRight aria-hidden />
              </Button>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function PreviewBody({ exerciseId }: { exerciseId: number }) {
  // round меняется по «Заново»: новый запрос — заново перемешанные варианты и чистое состояние.
  const [round, setRound] = useState(0);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [showAnswer, setShowAnswer] = useState(false);

  const preview = useQuery({
    queryKey: ["admin", "preview", exerciseId, round],
    queryFn: () => api<Preview>(`/admin/exercises/${exerciseId}/preview`),
    staleTime: Infinity,
    gcTime: 0,
  });
  const check = useMutation({
    mutationFn: (value: Answer) =>
      api<CheckResult>(`/admin/exercises/${exerciseId}/check`, { method: "POST", body: { answer: value } }),
  });

  const restart = () => {
    setRound((r) => r + 1);
    setAnswer(null);
    check.reset();
  };

  if (preview.isError) return <ErrorMessage>{errorText(preview.error, "Не удалось открыть задание")}</ErrorMessage>;
  if (!preview.data) return <Loading label="Открываем задание…" />;

  const { data } = preview;
  const result = check.data;

  return (
    <div className="grid gap-4">
      <ExerciseView
        key={round}
        exercise={{ id: data.id, type: data.type, payload: data.payload } as Exercise}
        locked={Boolean(result)}
        result={result ? { correct: result.correct } : null}
        onChange={setAnswer}
      />

      {result && (
        <div
          role="status"
          className={cn(
            "grid gap-1.5 rounded-xl border-2 p-3",
            result.correct ? "border-success/30 bg-success/10" : "border-destructive/30 bg-destructive/10",
          )}
        >
          <div className={cn("flex items-center gap-2 font-bold", result.correct ? "text-success" : "text-destructive")}>
            {result.correct ? <CircleCheck className="size-5" aria-hidden /> : <CircleX className="size-5" aria-hidden />}
            {result.correct ? "Верно!" : "Неверно"}
          </div>
          {result.details && <TestResults details={result.details} />}
          {!result.correct && (
            <p className="whitespace-pre-wrap">
              <strong>Правильный ответ:</strong> {result.correct_answer}
            </p>
          )}
          {result.explanation && <p className="text-muted-foreground">{result.explanation}</p>}
        </div>
      )}

      {showAnswer && !result && (
        <div className="grid gap-1.5 rounded-xl border-2 border-dashed p-3" data-testid="preview-answer">
          <p>
            <strong>Правильный ответ:</strong> {data.correct_answer}
          </p>
          {data.explanation && <p className="text-muted-foreground">{data.explanation}</p>}
        </div>
      )}

      {check.isError && <ErrorMessage>{errorText(check.error, "Не удалось проверить ответ")}</ErrorMessage>}

      <div className="flex flex-wrap gap-2">
        {!result && (
          <Button onClick={() => answer && check.mutate(answer)} disabled={!answer || check.isPending}>
            Проверить
          </Button>
        )}
        <Button variant="outline" onClick={restart}>
          <RotateCcw aria-hidden />
          Заново
        </Button>
        {!result && (
          <Button variant="ghost" onClick={() => setShowAnswer((v) => !v)} aria-pressed={showAnswer}>
            {showAnswer ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
            {showAnswer ? "Скрыть ответ" : "Показать ответ"}
          </Button>
        )}
      </div>
    </div>
  );
}
