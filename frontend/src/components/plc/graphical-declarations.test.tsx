import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { FbdModel, SfcModel } from "@/lib/plc";
import { declareFbdElements, declareSfcElements, graphicalDeclarations, renameStepReferences } from "./graphical-declarations";
import { FbdEditor } from "./fbd-editor";
import { SfcEditor } from "./sfc-editor";

vi.mock("@/components/code/code-editor", () => ({ CodeEditor: ({ value, onChange, label }: { value: string; onChange: (value: string) => void; label: string }) => <textarea aria-label={label} value={value} onChange={(event) => onChange(event.target.value)} /> }));

describe("Текстовые объявления графических языков", () => {
  it("выводит типы FBD по портам, включая PT, PV и выходы счётчиков", () => {
    const result = declareFbdElements({ variables: [], networks: [
      { target: "Elapsed", expr: { kind: "fb", type: "TON", instance: "", output: "ET", inputs: { IN: { kind: "var", name: "Enable" }, PT: { kind: "var", name: "Preset" } } } },
      { target: "Count", expr: { kind: "fb", type: "CTU", instance: "", output: "CV", inputs: { CU: { kind: "var", name: "Pulse" }, PV: { kind: "var", name: "Limit" } } } },
    ] });
    const types = Object.fromEntries(result.variables.map((item) => [item.name, item.type]));
    expect(types).toMatchObject({ T1: "TON", C1: "CTU", Enable: "BOOL", Preset: "TIME", Elapsed: "TIME", Pulse: "BOOL", Limit: "INT", Count: "INT" });
  });

  it("меняет тип автоматически созданных портов при выборе арифметического блока", () => {
    const first = declareFbdElements({ variables: [], networks: [{ target: "", expr: { kind: "op", op: "AND", args: [{ kind: "var", name: "" }, { kind: "var", name: "" }] } }] });
    const changed = structuredClone(first);
    if (changed.networks[0].expr.kind === "op") changed.networks[0].expr.op = "ADD";
    const result = declareFbdElements(changed);
    expect(result.variables.every((item) => item.type === "DINT")).toBe(true);
    expect(declareFbdElements(result)).toEqual(result);
  });

  it("сохраняет ручные типы, начальные значения и комментарии FBD", () => {
    const source = "PROGRAM Example\nVAR\n Value : REAL := 2.5; (* датчик *)\n Result : REAL;\nEND_VAR";
    const result = declareFbdElements({ declarations: source, variables: [], networks: [{ target: "Result", expr: { kind: "op", op: "ADD", args: [{ kind: "var", name: "Value" }, { kind: "var", name: "Offset" }] } }] });
    expect(result.declarations).toContain("Value : REAL := 2.5; (* датчик *)");
    expect(result.declarations).toContain("Offset : REAL;");
  });

  it("показывает неявные экземпляры FBD в старых проектах", () => {
    expect(graphicalDeclarations("FBD", { variables: [], networks: [{ target: "Ready", expr: { kind: "fb", type: "TON", instance: "Delay", output: "Q", inputs: {} } }] })).toContain("Delay : TON;");
  });

  it("выбирает тип MOVE и SEL по значениям, а не по прежнему выходу AND", () => {
    const first = declareFbdElements({ variables: [], networks: [{ target: "", expr: { kind: "op", op: "AND", args: [{ kind: "var", name: "" }, { kind: "var", name: "" }] } }] });
    const moved = declareFbdElements({ ...first, networks: [{ ...first.networks[0], expr: { kind: "op", op: "MOVE", args: [{ kind: "const", value: "2.5" }] } }] });
    expect(moved.variables.find((item) => item.name === "Output1")?.type).toBe("REAL");
    const selected = declareFbdElements({ variables: [], networks: [{ target: "Result", expr: { kind: "op", op: "SEL", args: [{ kind: "var", name: "Choose" }, { kind: "const", value: "FALSE" }, { kind: "const", value: "TRUE" }] } }] });
    expect(selected.variables.find((item) => item.name === "Result")?.type).toBe("BOOL");
    expect(selected.variables.find((item) => item.name === "Choose")?.type).toBe("BOOL");
  });

  it("объявляет состояния шагов, действия и простые условия SFC без дублей", () => {
    const result = declareSfcElements({ variables: [{ name: "lamp", type: "BOOL", init: "FALSE" }], steps: [{ name: "Idle", initial: true, actions: [{ qualifier: "N", var: "Lamp" }, { qualifier: "S", var: "" }] }], transitions: [{ from: "Idle", to: "Idle", condition: "Ready" }] });
    expect(result.declarations).toContain("Idle_X : BOOL;");
    expect(result.declarations).toContain("Idle_T : TIME;");
    expect(result.declarations).toContain("Action1 : BOOL;");
    expect(result.declarations).toContain("Ready : BOOL;");
    expect(result.variables.filter((item) => item.name.toLowerCase() === "lamp")).toHaveLength(1);
    expect(declareSfcElements(result)).toEqual(result);
  });

  it("переименовывает состояния шага и ссылки, сохраняя строки и комментарии", () => {
    const initial = declareSfcElements({ variables: [], steps: [{ name: "Idle", initial: true, actions: [{ qualifier: "P", code: "Lamp := Idle_X; (* Idle_X *) Text := 'Idle_X';" }] }], transitions: [{ from: "Idle", to: "Idle", condition: "Idle_T >= T#1s" }] });
    const renamed = renameStepReferences({ ...initial, steps: initial.steps.map((step) => ({ ...step, name: "Wait" })) }, "Idle", "Wait");
    expect(renamed.declarations).toContain("Wait_X : BOOL;");
    expect(renamed.declarations).not.toContain("Idle_X");
    expect(renamed.transitions[0].condition).toBe("Wait_T >= T#1s");
    expect(renamed.steps[0].actions[0].code).toBe("Lamp := Wait_X; (* Idle_X *) Text := 'Idle_X';");
  });
});

function EditableFbd() {
  const [model, setModel] = useState<FbdModel>({ variables: [], networks: [] });
  return <FbdEditor value={model} onChange={setModel} />;
}
function EditableSfc() {
  const [model, setModel] = useState<SfcModel>({ variables: [], steps: [], transitions: [] });
  return <SfcEditor value={model} onChange={setModel} />;
}

describe("Редакторы FBD и SFC", () => {
  it("добавляет сеть FBD с объявлениями и восстанавливает её через undo/redo", async () => {
    render(<EditableFbd />);
    await userEvent.click(screen.getByRole("button", { name: "Сеть" }));
    expect((screen.getByLabelText("Объявления FBD") as HTMLTextAreaElement).value).toContain("Output1 : BOOL;");
    await userEvent.click(screen.getByRole("button", { name: "Отменить (Ctrl+Z)" }));
    expect(screen.queryAllByTestId("fbd-network")).toHaveLength(0);
    expect((screen.getByLabelText("Объявления FBD") as HTMLTextAreaElement).value).not.toContain("Output1");
    await userEvent.click(screen.getByRole("button", { name: "Повторить (Ctrl+Y)" }));
    await userEvent.selectOptions(screen.getByLabelText("Блок"), "ADD");
    expect((screen.getByLabelText("Объявления FBD") as HTMLTextAreaElement).value).toContain("Output1 : DINT;");
  });

  it("добавляет шаг SFC и действие, фиксируя имя после ввода целиком", async () => {
    render(<EditableSfc />);
    await userEvent.click(screen.getByRole("button", { name: "Шаг" }));
    await userEvent.click(screen.getByRole("button", { name: "действие" }));
    const input = screen.getByLabelText("Переменная действия");
    await userEvent.clear(input); await userEvent.type(input, "Motor");
    expect((screen.getByLabelText("Объявления SFC") as HTMLTextAreaElement).value).not.toContain("Motor");
    fireEvent.blur(input);
    const source = (screen.getByLabelText("Объявления SFC") as HTMLTextAreaElement).value;
    expect(source).toContain("Step1_X : BOOL;"); expect(source).toContain("Step1_T : TIME;"); expect(source).toContain("Motor : BOOL;");
    expect(source).not.toMatch(/\bM\s*:/);
    await userEvent.click(screen.getByRole("button", { name: "Отменить (Ctrl+Z)" }));
    expect((screen.getByLabelText("Объявления SFC") as HTMLTextAreaElement).value).not.toContain("Motor");
  });
});
