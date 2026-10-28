import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { EXAMPLES, variableSuggestions, type LdModel } from "@/lib/plc";
import { rungToScheme } from "./ld-editor";
import { TraceTable } from "./trace-table";

describe("rungToScheme", () => {
  it("последовательный НЗ-контакт и параллельные ветви самоподхвата", () => {
    const rung = (EXAMPLES.LD.model as LdModel).rungs[0];
    const { scheme, values } = rungToScheme(rung);
    expect(scheme.rung).toEqual(["c0", { parallel: [["c1"], ["c2"]] }, "coil"]);
    expect(scheme.elements.find((e) => e.id === "e_c0")?.symbol).toBe("nc");
    expect(scheme.slots).toMatchObject({ c0: "Stop", c1: "Start", c2: "Motor", coil: "Motor" });
    expect(values.coil).toBe("e_coil");
  });

  it("подписывает фронты и таймеры", () => {
    const { scheme } = rungToScheme({ blocks: [[[{ var: "Btn", kind: "p" }, { var: "Ok", kind: "no" }]]], coil: { var: "T1", kind: "ton", pt: "T#2s" } });
    expect(scheme.rung).toEqual(["c0", "c1", "coil"]);
    expect(scheme.slots?.c0).toBe("↑ Btn");
    expect(scheme.slots?.coil).toBe("TON T1 T#2s");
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
