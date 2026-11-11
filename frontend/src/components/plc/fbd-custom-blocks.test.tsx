import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FbdFunctionBlock, FbdModel } from "@/lib/plc";
import { makeFbdBlock } from "./fbd-model";
import { declareFbdElements } from "./graphical-declarations";
import { updateFbdDefinitions, renameBlockType } from "./fbd-custom-blocks";
import { FbdCustomBlockEditor } from "./fbd-custom-block-editor";

vi.mock("@/components/code/code-editor", () => ({ CodeEditor: ({ value, onChange, label }: { value: string; onChange: (value: string) => void; label: string }) => <textarea aria-label={label} value={value} onChange={(event) => onChange(event.target.value)} /> }));
afterEach(() => vi.unstubAllGlobals());

const amp: FbdFunctionBlock = { name: "AMPLIFIER", source: "FUNCTION_BLOCK Amplifier END_FUNCTION_BLOCK", inputs: [{ name: "X", type: "REAL" }, { name: "Gain", type: "REAL", init: "2.0" }], outputs: [{ name: "Result", type: "REAL" }] };

it("keeps expression defaults in the native block initializer", () => {
  const block = { ...amp, inputs: [amp.inputs[0], { ...amp.inputs[1], init: "2.0 + 3.0", defaultExpression: true }] };
  const expr = makeFbdBlock("AMPLIFIER", { kind: "var", name: "Value" }, [block]);
  expect(expr).toMatchObject({ inputs: { X: { kind: "var", name: "Value" } } });
  if (expr.kind === "fb") expect(expr.inputs).not.toHaveProperty("Gain");
});

describe("Пользовательские блоки FBD", () => {
  it("создаёт экземпляр с типами пользовательских портов и начальными значениями", () => {
    const expr = makeFbdBlock("AMPLIFIER", { kind: "var", name: "Value" }, [amp]);
    expect(expr).toMatchObject({ output: "Result", inputs: { Gain: { kind: "const", value: "2.0" } } });
    const model = declareFbdElements({ variables: [], functionBlocks: [amp], networks: [{ target: "Out", expr }] });
    expect(Object.fromEntries(model.variables.map((item) => [item.name, item.type]))).toMatchObject({ FB1: "AMPLIFIER", Value: "REAL", Out: "REAL" });
  });

  it("обновляет порты и имя типа, сохраняя экземпляр и существующие связи", () => {
    const updated = { ...amp, name: "SCALE", inputs: [{ name: "X", type: "REAL" }, { name: "Offset", type: "REAL", init: "1.0" }], outputs: [{ name: "Y", type: "REAL" }] };
    const model: FbdModel = { variables: [], declarations: "VAR Unit : AMPLIFIER; Out : REAL; Value : REAL; END_VAR", functionBlocks: [amp], networks: [{ target: "Out", expr: { kind: "fb", type: "AMPLIFIER", instance: "Unit", output: "Result", inputs: { X: { kind: "var", name: "Value" }, Gain: { kind: "const", value: "3.0" } } } }] };
    const result = updateFbdDefinitions(model, [updated], "AMPLIFIER", "SCALE");
    expect(result.declarations).toContain("Unit : SCALE;");
    expect(result.networks[0].expr).toMatchObject({ type: "SCALE", instance: "Unit", output: "Y", inputs: { X: { name: "Value" }, Offset: { value: "1.0" } } });
  });

  it("переименовывает типы без изменений строковых литералов и комментариев", () => {
    expect(renameBlockType("VAR Unit : OLD; Text : STRING := 'Text : OLD'; (* Unit : OLD; *) END_VAR", "OLD", "NEW")).toBe("VAR Unit : NEW; Text : STRING := 'Text : OLD'; (* Unit : OLD; *) END_VAR");
  });

  it("сохраняет проверенный блок в проект после ответа сервера", async () => {
    const saved = vi.fn();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ ok: true, blocks: [amp], errors: [] })));
    render(<FbdCustomBlockEditor blocks={[]} onSave={saved} onClose={() => {}} />);
    await userEvent.click(screen.getByRole("button", { name: "Проверить и сохранить блок" }));
    expect(await screen.findByText("Блок сохранён и доступен в библиотеке FBD.")).toBeInTheDocument();
    expect(saved).toHaveBeenCalledWith([amp], undefined, "AMPLIFIER");
  });

  it("не сохраняет исходник с ошибкой и показывает её строку", async () => {
    const saved = vi.fn();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ ok: false, blocks: [], errors: [{ message: "Неизвестная переменная Missing", line: 3, col: 1, element_id: "functionBlocks/0" }] })));
    render(<FbdCustomBlockEditor blocks={[]} onSave={saved} onClose={() => {}} />);
    fireEvent.change(screen.getByLabelText("Код пользовательского блока"), { target: { value: "FUNCTION_BLOCK Broken" } });
    await userEvent.click(screen.getByRole("button", { name: "Проверить и сохранить блок" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("строка 3: Неизвестная переменная Missing");
    expect(saved).not.toHaveBeenCalled();
  });
});
