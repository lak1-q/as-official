import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { EXAMPLES, variableSuggestions, type LdModel } from "@/lib/plc";
import { LdEditor } from "./ld-editor";
import { TraceTable } from "./trace-table";

function EditableLd({ onChange }: { onChange?: (model: LdModel) => void }) {
  const [model, setModel] = useState(() => structuredClone(EXAMPLES.LD.model as LdModel));
  return <LdEditor value={model} onChange={(next) => { setModel(next); onChange?.(next); }} />;
}

describe("Редактор LD", () => {
  it("вставляет контакт на схему и поддерживает отмену", async () => {
    render(<EditableLd />);
    await userEvent.click(screen.getByRole("button", { name: /^Контакт Stop,/ }));
    expect(screen.getByLabelText("Тип элемента")).toHaveValue("nc");
    await userEvent.click(screen.getByRole("button", { name: "Вставить контакт: Нормально открытый" }));
    await userEvent.type(screen.getByLabelText("Имя элемента на схеме"), "Enable{Enter}");
    expect(screen.getByRole("button", { name: /^Контакт Enable,/ })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Отменить (Ctrl+Z)" }));
    await userEvent.click(screen.getByRole("button", { name: "Отменить (Ctrl+Z)" }));
    expect(screen.queryByRole("button", { name: /^Контакт Enable,/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Контакт \?\?\?,/ })).not.toBeInTheDocument();
  });

  it("отображает таймер как блок с выводами и редактирует PT", async () => {
    const onChange = vi.fn();
    render(<EditableLd onChange={onChange} />);
    const block = screen.getByTestId("ld-block-TON");
    for (const pin of ["IN", "PT", "Q", "ET"]) expect(within(block).getByText(pin, { exact: true })).toBeInTheDocument();
    expect(within(block).getByText("T#200ms")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "TON T1" }));
    fireEvent.change(screen.getByLabelText("Вход PT"), { target: { value: "T#2s" } });
    expect(within(screen.getByTestId("ld-block-TON")).getByText("T#2s")).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText("Тип элемента"), "ctu");
    expect(onChange.mock.lastCall?.[0].rungs[1].coil.inputs).toEqual({});
    expect(screen.getByLabelText("Вход PV")).toBeInTheDocument();
    expect(screen.getByTestId("ld-canvas").querySelector("circle")).toBeNull();
  });

  it("редактирует элементы через контекстное меню", async () => {
    render(<EditableLd />);
    fireEvent.contextMenu(screen.getByRole("button", { name: /^Контакт Start,/ }), { clientX: 100, clientY: 100 });
    await userEvent.click(screen.getByRole("menuitem", { name: "Параллельная ветвь" }));
    await userEvent.type(screen.getByLabelText("Имя элемента на схеме"), "Manual{Enter}");
    expect(screen.getByRole("button", { name: /^Контакт Manual,/ })).toBeInTheDocument();
    expect(screen.getAllByTestId("ld-rung")).toHaveLength(3);
  });
});

describe("variableSuggestions", () => {
  it("добавляет выходы экземпляров блоков", () => {
    expect(variableSuggestions([{ name: "Run", type: "BOOL" }], [{ name: "T1", type: "TON" }])).toEqual(["Run", "T1.Q", "T1.ET"]);
  });
});

describe("TraceTable", () => {
  it("показывает BOOL как TRUE/FALSE и выделяет изменения", () => {
    render(<TraceTable columns={["Цикл", "Время", "Motor", "N"]} rows={[[0, "T#0ms", false, 1], [1, "T#100ms", true, 1]]} />);
    const cells = screen.getAllByRole("cell");
    expect(cells[2]).toHaveTextContent("FALSE");
    expect(cells[6]).toHaveTextContent("TRUE");
    expect(cells[6]).toHaveClass("font-bold"); // Motor изменился
    expect(cells[7]).not.toHaveClass("font-bold"); // N не изменился
  });
});
