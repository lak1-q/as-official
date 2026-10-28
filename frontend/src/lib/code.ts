import { useMutation } from "@tanstack/react-query";
import { api } from "./api";
import type { CodeExample, RunResult } from "./types";

/** Запуск кода на сервере (песочница, кнопка «Запустить» в задачах). */
export function useRunCode() {
  return useMutation({
    mutationFn: (body: { code: string; stdin: string }) => api<RunResult>("/run", { method: "POST", body }),
  });
}

/** Значение в стиле Python: строки в одинарных кавычках, True/False/None. */
export function pyRepr(value: unknown): string {
  if (value === null || value === undefined) return "None";
  if (typeof value === "boolean") return value ? "True" : "False";
  if (typeof value === "string") return `'${value.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;
  if (Array.isArray(value)) return `[${value.map(pyRepr).join(", ")}]`;
  if (typeof value === "object") return `{${Object.entries(value).map(([k, v]) => `${pyRepr(k)}: ${pyRepr(v)}`).join(", ")}}`;
  return String(value);
}

/** Пример задачи на функцию в виде «вызов → результат». */
export function describeExample(example: CodeExample, fn = ""): { call: string; result: string } {
  const call = example.check ?? `${fn}(${(example.args ?? []).map(pyRepr).join(", ")})`;
  const result = example.raises ? `исключение ${example.raises}` : pyRepr(example.expected);
  return { call, result };
}
