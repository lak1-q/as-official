import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Fill } from "@/components/exercises/fill";
import { describeExample, pyRepr } from "@/lib/code";
import { TestResults } from "./test-results";

describe("pyRepr", () => {
  it("показывает значения как в Python", () => {
    expect(pyRepr([1, "a", true, null])).toBe("[1, 'a', True, None]");
    expect(pyRepr({ words: 2, longest: "кот" })).toBe("{'words': 2, 'longest': 'кот'}");
    expect(pyRepr("it's")).toBe("'it\\'s'");
  });

  it("описывает пример вызова функции и пример с исключением", () => {
    expect(describeExample({ args: [3, "x"], expected: 9 }, "f")).toEqual({ call: "f(3, 'x')", result: "9" });
    expect(describeExample({ check: "Acc().take(1)", raises: "ValueError" })).toEqual({
      call: "Acc().take(1)",
      result: "исключение ValueError",
    });
  });
});

describe("Fill", () => {
  it("отдаёт ответ, только когда заполнены все пропуски", async () => {
    const onChange = vi.fn();
    render(<Fill payload={{ prompt: "?", code: "for i in ___(3):\n    ___(i)" }} locked={false} result={null} onChange={onChange} />);
    await userEvent.type(screen.getByLabelText("Пропуск 1"), "range");
    expect(onChange).toHaveBeenLastCalledWith(null);
    await userEvent.type(screen.getByLabelText("Пропуск 2"), "print");
    expect(onChange).toHaveBeenLastCalledWith({ blanks: ["range", "print"] });
  });
});

describe("TestResults", () => {
  it("скрытые тесты показывает без входных данных", () => {
    render(
      <TestResults
        details={{
          passed: false,
          stdout: "",
          stderr: "",
          tests: [
            { ok: false, hidden: false, input: "square(3)", expected: "9", got: "6", error: null },
            { ok: false, hidden: true, error: "Скрытый тест не пройден" },
          ],
        }}
      />,
    );
    expect(screen.getByText("Тесты: пройдено 0 из 2")).toBeInTheDocument();
    expect(screen.getByText("square(3)")).toBeInTheDocument();
    expect(screen.getByText("6")).toBeInTheDocument();
    expect(screen.getByText("Скрытый тест 2")).toBeInTheDocument();
  });
});
