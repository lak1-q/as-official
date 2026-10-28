import type { Answer } from "@/lib/types";

export type ExerciseProps<P> = {
  payload: P;
  /** После проверки ответ менять нельзя. */
  locked: boolean;
  /** Результат проверки (если уже проверено) — для подсветки. */
  result: { correct: boolean } | null;
  /** Вызывается с готовым ответом или с null, пока ответ не полный. */
  onChange: (answer: Answer | null) => void;
};
