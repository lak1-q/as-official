import type { Exercise } from "../types";
import BuildScheme from "./BuildScheme";
import Choice from "./Choice";
import FindError from "./FindError";
import Matching from "./Matching";
import Ordering from "./Ordering";
import type { ExerciseProps } from "./types";

const TITLES: Record<Exercise["type"], string> = {
  choice: "Выберите ответ",
  matching: "Соедините пары",
  ordering: "Расставьте по порядку",
  build_scheme: "Соберите схему",
  find_error: "Найдите ошибку",
};

type Props = Omit<ExerciseProps<unknown>, "payload"> & { exercise: Exercise };

export default function ExerciseView({ exercise, ...rest }: Props) {
  const common = rest;
  return (
    <section className="exercise" aria-live="polite">
      <div className="exercise-type">{TITLES[exercise.type]}</div>
      <h2 className="exercise-prompt">{exercise.payload.prompt}</h2>
      {exercise.type === "choice" && <Choice payload={exercise.payload} {...common} />}
      {exercise.type === "matching" && <Matching payload={exercise.payload} {...common} />}
      {exercise.type === "ordering" && <Ordering payload={exercise.payload} {...common} />}
      {exercise.type === "build_scheme" && <BuildScheme payload={exercise.payload} {...common} />}
      {exercise.type === "find_error" && <FindError payload={exercise.payload} {...common} />}
    </section>
  );
}
