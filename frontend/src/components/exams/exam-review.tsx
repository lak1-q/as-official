import { cn } from "cn";
import { CircleCheck, CircleX } from "lucide-react";
import type { ReactNode } from "react";
import type { ReviewItem } from "@/lib/exams";

type Props = {
  items: ReviewItem[];
  /** Показывать тему (экзаменационный вопрос) у каждого задания — в итоговых тестах. */
  showTopic?: boolean;
};

/** Разбор завершённого теста: все задания подряд — ваш ответ, правильный ответ и пояснение. */
export function ExamReview({ items, showTopic = false }: Props) {
  return (
    <ol className="grid gap-3" aria-label="Разбор заданий">
      {items.map((item, index) => (
        <li
          key={item.exercise_id}
          className={cn("grid gap-3 rounded-xl border-2 p-4", item.correct ? "border-success/40" : "border-destructive/40")}
          data-testid="review-item"
          data-correct={item.correct}
        >
          <div className="flex items-start gap-2">
            {item.correct ? (
              <CircleCheck className="mt-0.5 size-5 shrink-0 text-success" aria-label="Верно" />
            ) : (
              <CircleX className="mt-0.5 size-5 shrink-0 text-destructive" aria-label="Неверно" />
            )}
            <div className="grid gap-1">
              <div className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                Задание {index + 1}
                {showTopic && <span className="font-normal normal-case"> · {item.topic}</span>}
              </div>
              <p className="font-semibold">{item.payload.prompt}</p>
            </div>
          </div>
          <Answers item={item} />
          {item.explanation && <p className="text-muted-foreground">{item.explanation}</p>}
        </li>
      ))}
    </ol>
  );
}

function Answers({ item }: { item: ReviewItem }) {
  if (item.type === "matching") return <MatchingAnswers item={item} />;
  const given = item.your_answer?.choice;
  return (
    <div className="grid gap-1.5">
      {item.type === "choice" && (
        <Line label="Ваш ответ" tone={item.correct ? "ok" : "bad"}>
          {typeof given === "string" ? given : <NoAnswer />}
        </Line>
      )}
      {(!item.correct || item.type !== "choice") && (
        <Line label="Правильный ответ" tone="ok">
          {item.correct_answer}
        </Line>
      )}
    </div>
  );
}

/** Сопоставление: по каждой левой части — что выбрано и, если неверно, правильная пара. */
function MatchingAnswers({ item }: { item: ReviewItem }) {
  const left = (item.payload.left as string[] | undefined) ?? [];
  const correct = (item.answer.pairs as Record<string, string> | undefined) ?? {};
  const given = (item.your_answer?.pairs as Record<string, string> | undefined) ?? null;
  return (
    <div className="grid gap-1.5">
      {!given && (
        <Line label="Ваш ответ" tone="bad">
          <NoAnswer />
        </Line>
      )}
      <ul className="grid gap-1.5" aria-label="Пары">
        {left.map((l) => {
          const mine = given?.[l];
          const ok = mine === correct[l];
          return (
            <li key={l} className="grid gap-0.5 rounded-lg bg-muted/50 px-3 py-2" data-testid="review-pair" data-correct={ok}>
              <span className="font-medium">{l}</span>
              {given && (
                <span className={cn("flex items-start gap-1.5", ok ? "text-success" : "text-destructive")}>
                  {ok ? <CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden /> : <CircleX className="mt-0.5 size-4 shrink-0" aria-hidden />}
                  {mine ?? "—"}
                </span>
              )}
              {(!given || !ok) && (
                <span className="text-success">
                  <span className="text-muted-foreground">Верно: </span>
                  {correct[l]}
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Line({ label, tone, children }: { label: string; tone: "ok" | "bad"; children: ReactNode }) {
  return (
    <p>
      <span className="text-muted-foreground">{label}: </span>
      <span className={cn("font-medium", tone === "ok" ? "text-success" : "text-destructive")}>{children}</span>
    </p>
  );
}

function NoAnswer() {
  return <span className="italic">нет ответа</span>;
}
