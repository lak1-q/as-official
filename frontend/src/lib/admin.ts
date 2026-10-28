import type { AdminLesson, Exercise } from "./types";

export const STATUS_LABEL: Record<AdminLesson["status"], string> = {
  draft: "Черновик",
  published: "Опубликован",
  archived: "В архиве",
};

export type ExerciseType = Exercise["type"];

export const TYPE_LABEL: Record<ExerciseType, string> = {
  choice: "Выбор ответа",
  matching: "Сопоставление",
  ordering: "По порядку",
  build_scheme: "Сборка схемы",
  find_error: "Найди ошибку",
  code: "Напиши код",
  predict: "Предскажи вывод",
  fill: "Заполни пропуски",
};

const SCHEME = {
  rung: ["stop", { parallel: [["start"], ["hold"]] }, "coil"],
  slots: { stop: "Кнопка «Стоп»", start: "Кнопка «Пуск»", hold: "Контакт KM", coil: "Катушка KM" },
  elements: [
    { id: "no", symbol: "no", label: "Замыкающий контакт (НО)" },
    { id: "nc", symbol: "nc", label: "Размыкающий контакт (НЗ)" },
    { id: "coil", symbol: "coil", label: "Катушка" },
  ],
};

/** Шаблоны помогают начать: в них видна структура payload и answer каждого типа. */
export const TEMPLATES: Record<ExerciseType, { payload: unknown; answer: unknown }> = {
  choice: { payload: { prompt: "Вопрос?", options: ["Вариант 1", "Вариант 2", "Вариант 3"] }, answer: { correct: 0 } },
  matching: {
    payload: { prompt: "Сопоставьте пары.", left: ["A", "B"], right: ["1", "2"] },
    answer: { pairs: { A: "1", B: "2" } },
  },
  ordering: {
    payload: { prompt: "Расставьте по порядку.", items: ["Первый шаг", "Второй шаг", "Третий шаг"] },
    answer: { order: ["Первый шаг", "Второй шаг", "Третий шаг"] },
  },
  build_scheme: {
    payload: { prompt: "Соберите схему пуска с самоблокировкой.", ...SCHEME },
    answer: { slots: { stop: "nc", start: "no", hold: "no", coil: "coil" } },
  },
  find_error: {
    payload: {
      prompt: "Найдите ошибку.",
      items: [
        { id: "a", text: "Верное утверждение" },
        { id: "b", text: "Ошибочное утверждение" },
      ],
    },
    answer: { target: "b" },
  },
  code: {
    payload: {
      prompt: "Напишите функцию double(x), возвращающую удвоенное число.",
      mode: "function",
      function: "double",
      starter: "def double(x):\n    pass\n",
      examples: [{ args: [2], expected: 4 }],
    },
    answer: {
      tests: [{ args: [2], expected: 4 }, { args: [-3], expected: -6, hidden: true }],
      solution: "def double(x):\n    return x * 2\n",
    },
  },
  predict: {
    payload: { prompt: "Что напечатает программа?", code: "x = 2\nprint(x * 3)" },
    answer: { output: "6" },
  },
  fill: {
    payload: { prompt: "Заполните пропуск.", code: "for i in ___(3):\n    print(i)" },
    answer: { blanks: [["range"]] },
  },
};
