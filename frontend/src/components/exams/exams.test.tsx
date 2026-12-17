import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Choice } from "@/components/exercises/choice";
import { Matching } from "@/components/exercises/matching";
import { formatClock, formatDuration, plural, type ReviewItem } from "@/lib/exams";
import { ExamReview } from "./exam-review";

const base = { locked: false, result: null };

describe("Начальный ответ в заданиях (возврат к вопросу теста)", () => {
  it("Choice показывает ранее выбранный вариант и даёт его сменить", async () => {
    const onChange = vi.fn();
    render(<Choice {...base} payload={{ prompt: "?", options: ["A", "B"] }} initial={{ choice: "B" }} onChange={onChange} />);
    expect(screen.getByRole("radio", { name: /B/ })).toHaveAttribute("aria-checked", "true");
    await userEvent.click(screen.getByRole("radio", { name: /A/ }));
    expect(onChange).toHaveBeenLastCalledWith({ choice: "A" });
    expect(screen.getByRole("radio", { name: /B/ })).toHaveAttribute("aria-checked", "false");
  });

  it("Matching восстанавливает собранные пары", async () => {
    const onChange = vi.fn();
    const pairs = { НО: "замыкает", НЗ: "размыкает" };
    render(<Matching {...base} payload={{ prompt: "?", left: ["НО", "НЗ"], right: ["размыкает", "замыкает"] }} initial={{ pairs }} onChange={onChange} />);
    expect(onChange).toHaveBeenLastCalledWith({ pairs });
    // пару можно разорвать и собрать заново
    await userEvent.click(screen.getByRole("button", { name: "замыкает" }));
    expect(onChange).toHaveBeenLastCalledWith(null);
  });

  it("без начального ответа ничего не выбрано", () => {
    render(<Choice {...base} payload={{ prompt: "?", options: ["A", "B"] }} onChange={vi.fn()} />);
    for (const radio of screen.getAllByRole("radio")) expect(radio).toHaveAttribute("aria-checked", "false");
  });
});

const choiceItem = (overrides: Partial<ReviewItem>): ReviewItem => ({
  exercise_id: 1,
  type: "choice",
  topic: "Вопрос 5. Статические и астатические САУ",
  payload: { prompt: "Порядок астатизма равен…", options: ["Числу интеграторов", "Порядку уравнения"] },
  answer: { correct: 0 },
  your_answer: { choice: "Числу интеграторов" },
  correct: true,
  correct_answer: "Числу интеграторов",
  explanation: "Каждый интегратор повышает порядок астатизма.",
  ...overrides,
});

describe("ExamReview", () => {
  it("показывает все задания: верные и неверные, с правильным ответом и пояснением", () => {
    render(
      <ExamReview
        items={[
          choiceItem({}),
          choiceItem({ exercise_id: 2, your_answer: { choice: "Порядку уравнения" }, correct: false }),
          choiceItem({ exercise_id: 3, your_answer: null, correct: false }),
        ]}
      />,
    );
    const items = screen.getAllByTestId("review-item");
    expect(items.map((i) => i.dataset.correct)).toEqual(["true", "false", "false"]);
    // верный ответ не дублируется строкой «Правильный ответ»
    expect(within(items[0]).queryByText(/Правильный ответ/)).toBeNull();
    expect(within(items[1]).getByText("Порядку уравнения")).toBeInTheDocument();
    expect(within(items[1]).getByText(/Правильный ответ/).parentElement).toHaveTextContent("Числу интеграторов");
    expect(within(items[2]).getByText("нет ответа")).toBeInTheDocument();
    expect(within(items[2]).getByText(/Каждый интегратор/)).toBeInTheDocument();
    expect(screen.queryByText(/Вопрос 5\./)).toBeNull();
  });

  it("в сопоставлении отмечает каждую пару и показывает верную для ошибочных", () => {
    const item: ReviewItem = {
      ...choiceItem({}),
      type: "matching",
      payload: { prompt: "Сопоставьте", left: ["П", "И"], right: ["Kп", "1/(Tи·p)"] },
      answer: { pairs: { П: "Kп", И: "1/(Tи·p)" } },
      your_answer: { pairs: { П: "1/(Tи·p)", И: "Kп" } },
      correct: false,
      correct_answer: "П — Kп; И — 1/(Tи·p)",
    };
    render(<ExamReview items={[item]} showTopic />);
    const pairs = screen.getAllByTestId("review-pair");
    expect(pairs.map((p) => p.dataset.correct)).toEqual(["false", "false"]);
    expect(pairs[0]).toHaveTextContent("Верно: Kп");
    expect(screen.getByText(/Вопрос 5\./)).toBeInTheDocument();
  });
});

describe("форматирование", () => {
  it("время и склонения", () => {
    expect(formatClock(1200)).toBe("20:00");
    expect(formatClock(65.2)).toBe("1:06");
    expect(formatClock(-3)).toBe("0:00");
    expect(formatDuration(45)).toBe("45 с");
    expect(formatDuration(185)).toBe("3 мин 05 с");
    expect([1, 3, 5, 11, 22].map((n) => plural(n, ["тест", "теста", "тестов"]))).toEqual(["тест", "теста", "тестов", "тестов", "теста"]);
  });
});
