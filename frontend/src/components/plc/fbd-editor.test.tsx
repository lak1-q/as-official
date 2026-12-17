import { useState } from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { FbdModel } from "@/lib/plc";
import { FbdEditor } from "./fbd-editor";

vi.mock("@/components/code/code-editor", () => ({ CodeEditor: ({ value, onChange, label }: { value: string; onChange: (value: string) => void; label: string }) => <textarea aria-label={label} value={value} onChange={(event) => onChange(event.target.value)} /> }));

function Editor({ changed }: { changed?: (model: FbdModel) => void }) {
  const [model, setModel] = useState<FbdModel>({ variables: [{ name: "Start", type: "BOOL" }, { name: "Permit", type: "BOOL" }, { name: "Motor", type: "BOOL" }], networks: [{ target: "Motor", expr: { kind: "op", op: "AND", args: [{ kind: "var", name: "Start" }, { kind: "var", name: "Permit" }] } }] });
  return <FbdEditor value={model} onChange={(next) => { setModel(next); changed?.(next); }} />;
}

describe("Прямое редактирование диаграммы FBD", () => {
  it("редактирует подпись на схеме и объявляет новое имя", async () => {
    render(<Editor />);
    await userEvent.dblClick(screen.getByRole("button", { name: "Переменная Start" }));
    const input = screen.getByLabelText("Подпись элемента FBD");
    fireEvent.change(input, { target: { value: "Sensor" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(screen.getByRole("button", { name: "Переменная Sensor" })).toBeInTheDocument();
    expect((screen.getByLabelText("Объявления FBD") as HTMLTextAreaElement).value).toContain("Sensor : BOOL;");
  });

  it("вставляет NOT в выбранное соединение через контекстное меню и отменяет вставку", async () => {
    const changed = vi.fn(); render(<Editor changed={changed} />);
    fireEvent.contextMenu(screen.getByRole("button", { name: "Соединение входа IN1" }), { clientX: 100, clientY: 100 });
    await userEvent.click(screen.getByRole("menuitem", { name: "Вставить блок в соединение" }));
    await userEvent.type(screen.getByLabelText("Найти блок FBD"), "NOT");
    await userEvent.click(screen.getByRole("button", { name: "Выбрать блок NOT" }));
    expect(screen.getByRole("button", { name: "Блок NOT" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Переменная Start" })).toBeInTheDocument();
    expect(changed.mock.lastCall?.[0].networks[0].expr.args[0]).toEqual({ kind: "op", op: "NOT", args: [{ kind: "var", name: "Start" }] });
    await userEvent.click(screen.getByRole("button", { name: "Отменить (Ctrl+Z)" }));
    expect(screen.queryByRole("button", { name: "Блок NOT" })).not.toBeInTheDocument();
  });

  it("показывает свойства выбранного входа вместо формы всего дерева", async () => {
    render(<Editor />);
    await userEvent.click(screen.getByRole("button", { name: "Вход IN2" }));
    expect(within(screen.getByTestId("fbd-properties")).getByLabelText("Переменная")).toHaveValue("Permit");
    expect(screen.queryByLabelText("Блок")).not.toBeInTheDocument();
  });

  it("вставляет сеть перед выбранной, переносит, дублирует и сохраняет комментарий", async () => {
    const changed = vi.fn(); render(<Editor changed={changed} />);
    await userEvent.click(screen.getByRole("button", { name: "Сеть перед" }));
    expect(changed.mock.lastCall?.[0].networks[1].target).toBe("Motor");
    fireEvent.change(screen.getByLabelText("Комментарий сети FBD"), { target: { value: "Блокировка" } });
    fireEvent.blur(screen.getByLabelText("Комментарий сети FBD"));
    await userEvent.click(screen.getByRole("button", { name: "Сеть вниз" }));
    expect(changed.mock.lastCall?.[0].networks[1].comment).toBe("Блокировка");
    await userEvent.click(screen.getByRole("button", { name: "Дублировать сеть" }));
    expect(changed.mock.lastCall?.[0].networks[2].comment).toBe("Блокировка");
    await userEvent.click(screen.getByRole("button", { name: "Свернуть сеть 3" }));
    expect(within(screen.getAllByTestId("fbd-network")[2]).queryByTestId("fbd-diagram")).not.toBeInTheDocument();
  });
});
