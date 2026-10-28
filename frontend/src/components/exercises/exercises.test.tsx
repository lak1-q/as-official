import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Choice } from "./choice";
import { Matching } from "./matching";
import { Ordering } from "./ordering";

const base = { locked: false, result: null };

describe("Choice", () => {
  it("передаёт выбранный вариант и помечает его", async () => {
    const onChange = vi.fn();
    render(<Choice {...base} payload={{ prompt: "?", options: ["Датчик", "ПЛК"] }} onChange={onChange} />);
    await userEvent.click(screen.getByRole("radio", { name: /ПЛК/ }));
    expect(onChange).toHaveBeenLastCalledWith({ choice: "ПЛК" });
    expect(screen.getByRole("radio", { name: /ПЛК/ })).toHaveAttribute("aria-checked", "true");
  });

  it("после проверки нельзя выбрать другой вариант", async () => {
    const onChange = vi.fn();
    render(<Choice payload={{ prompt: "?", options: ["A", "B"] }} locked result={{ correct: true }} onChange={onChange} />);
    await userEvent.click(screen.getByRole("radio", { name: /B/ }));
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe("Matching", () => {
  it("ответ готов, только когда все пары собраны", async () => {
    const onChange = vi.fn();
    render(<Matching {...base} payload={{ prompt: "?", left: ["НО", "НЗ"], right: ["замыкает", "размыкает"] }} onChange={onChange} />);
    await userEvent.click(screen.getByRole("button", { name: "НО" }));
    await userEvent.click(screen.getByRole("button", { name: "замыкает" }));
    expect(onChange).toHaveBeenLastCalledWith(null);
    await userEvent.click(screen.getByRole("button", { name: "НЗ" }));
    await userEvent.click(screen.getByRole("button", { name: "размыкает" }));
    expect(onChange).toHaveBeenLastCalledWith({ pairs: { НО: "замыкает", НЗ: "размыкает" } });
  });

  it("повторное нажатие на правую часть разрывает пару", async () => {
    const onChange = vi.fn();
    render(<Matching {...base} payload={{ prompt: "?", left: ["A"], right: ["1"] }} onChange={onChange} />);
    await userEvent.click(screen.getByRole("button", { name: "A" }));
    await userEvent.click(screen.getByRole("button", { name: "1" }));
    expect(onChange).toHaveBeenLastCalledWith({ pairs: { A: "1" } });
    await userEvent.click(screen.getByRole("button", { name: "1" }));
    expect(onChange).toHaveBeenLastCalledWith(null);
  });
});

describe("Ordering", () => {
  it("собирает порядок из нажатий и позволяет убрать шаг", async () => {
    const onChange = vi.fn();
    render(<Ordering {...base} payload={{ prompt: "?", items: ["Пуск", "Работа", "Стоп"] }} onChange={onChange} />);
    const pool = within(screen.getByTestId("ordering-pool"));
    const answer = within(screen.getByRole("list", { name: "Ваш порядок" }));
    await userEvent.click(pool.getByRole("button", { name: "Стоп" }));
    await userEvent.click(pool.getByRole("button", { name: "Пуск" }));
    // «Стоп» поставили первым по ошибке — убираем его из ответа и ставим в конец.
    await userEvent.click(answer.getByRole("button", { name: /Стоп/ }));
    await userEvent.click(pool.getByRole("button", { name: "Работа" }));
    await userEvent.click(pool.getByRole("button", { name: "Стоп" }));
    expect(onChange).toHaveBeenLastCalledWith({ order: ["Пуск", "Работа", "Стоп"] });
  });
});
