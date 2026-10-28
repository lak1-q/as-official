import type { Exercise } from "@/lib/types";
import { BuildScheme } from "./build-scheme";
import { Choice } from "./choice";
import { CodeTask } from "./code-task";
import { Fill } from "./fill";
import { FindError } from "./find-error";
import { Matching } from "./matching";
import { Ordering } from "./ordering";
import { Predict } from "./predict";
import type { ExerciseProps } from "./types";

export const EXERCISE_TITLES: Record<Exercise["type"], string> = {
  choice: "Выберите ответ",
  matching: "Соедините пары",
  ordering: "Расставьте по порядку",
  build_scheme: "Соберите схему",
  find_error: "Найдите ошибку",
  code: "Напишите код",
  predict: "Что напечатает программа?",
  fill: "Заполните пропуски",
};

type Props = Omit<ExerciseProps<unknown>, "payload"> & { exercise: Exercise };

export function ExerciseView({ exercise, ...common }: Props) {
  return (
    <section className="grid gap-4" aria-live="polite" data-testid="exercise">
      <div className="text-xs font-semibold tracking-wide text-primary uppercase">{EXERCISE_TITLES[exercise.type]}</div>
      <h2 className="text-xl leading-snug font-semibold" data-testid="exercise-prompt">
        {exercise.payload.prompt}
      </h2>
      {exercise.type === "choice" && <Choice payload={exercise.payload} {...common} />}
      {exercise.type === "matching" && <Matching payload={exercise.payload} {...common} />}
      {exercise.type === "ordering" && <Ordering payload={exercise.payload} {...common} />}
      {exercise.type === "build_scheme" && <BuildScheme payload={exercise.payload} {...common} />}
      {exercise.type === "find_error" && <FindError payload={exercise.payload} {...common} />}
      {exercise.type === "code" && <CodeTask payload={exercise.payload} {...common} />}
      {exercise.type === "predict" && <Predict payload={exercise.payload} {...common} />}
      {exercise.type === "fill" && <Fill payload={exercise.payload} {...common} />}
    </section>
  );
}
