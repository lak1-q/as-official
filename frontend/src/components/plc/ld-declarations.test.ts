import { describe, expect, it } from "vitest";
import type { LdModel } from "@/lib/plc";
import { declareLdElements, declarationHints, ldDeclarations, nameLdElements } from "./ld-declarations";

describe("Объявления LD", () => {
  it("добавляет BOOL и экземпляры FB без дублирования и изменения существующего текста", () => {
    const declarations = "PROGRAM Main\nVAR\n    Start : BOOL := TRUE; (* кнопка *)\nEND_VAR";
    const model: LdModel = { variables: [], declarations, rungs: [
      { blocks: [[[{ var: "START", kind: "no" }, { var: "Enable", kind: "no" }]]], coil: { var: "T1", kind: "ton" } },
      { blocks: [[[{ var: "T1.Q", kind: "no" }]]], coil: { var: "Motor", kind: "out" } },
    ] };
    const next = declareLdElements(model);
    expect(next.declarations).toContain("Start : BOOL := TRUE; (* кнопка *)");
    expect(next.variables.map((v) => [v.name, v.type])).toEqual([["Start", "BOOL"], ["Enable", "BOOL"], ["T1", "TON"], ["Motor", "BOOL"]]);
    expect(declareLdElements(next)).toEqual(next);
  });

  it("назначает имена новым элементам сразу и учитывает существующие имена", () => {
    const model: LdModel = { variables: [{ name: "contact1", type: "BOOL" }], rungs: [{ blocks: [[[{ var: "", kind: "no" }]]], coil: { var: "", kind: "out" } }] };
    const result = nameLdElements(model);
    expect(result.rungs[0].blocks[0][0][0].var).toBe("Contact2");
    expect(result.declarations).toContain("Contact2 : BOOL;");
    expect(result.declarations).toContain("Coil1 : BOOL;");
  });

  it("не принимает имена из комментариев и строк за объявления", () => {
    const source = "VAR\n (* Fake : BOOL; *)\n Text : STRING := 'FalseVar : INT;';\n A, B : BOOL; // Other : INT;\n END_VAR";
    expect(declarationHints(source).map((item) => item.name)).toEqual(["Text", "A", "B"]);
  });

  it("не добавляет переменные в раздел констант", () => {
    const result = declareLdElements({ variables: [], declarations: "VAR CONSTANT Limit : INT := 2; END_VAR", rungs: [{ blocks: [], coil: { var: "Motor", kind: "out" } }] });
    expect(result.declarations).toContain("END_VAR\nVAR\n    Motor : BOOL;\nEND_VAR");
  });

  it("показывает неявные FB в старых проектах", () => {
    expect(ldDeclarations({ variables: [], rungs: [{ blocks: [], coil: { var: "Timer", kind: "ton" } }] })).toContain("Timer : TON;");
  });
});
