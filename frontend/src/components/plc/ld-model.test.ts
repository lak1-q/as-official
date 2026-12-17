import { describe, expect, it } from "vitest";
import { insertParallel, moveContact } from "./ld-model";
import type { LdRung } from "@/lib/plc";

describe("Операции над цепями LD", () => {
  it("добавляет ветвь только к выбранному контакту последовательной цепи", () => {
    const rungs: LdRung[] = [{ blocks: [[[{ kind: "no", var: "A" }, { kind: "no", var: "B" }, { kind: "no", var: "C" }]]], coil: { kind: "out", var: "Q" } }];
    insertParallel(rungs, { rung: 0, kind: "contact", block: 0, branch: 0, index: 1 });
    expect(rungs[0].blocks.map((block) => block.map((branch) => branch.map((contact) => contact.var)))).toEqual([[["A"]], [["B"], [""]], [["C"]]]);
  });
  it("перемещает контакт между сетями без потери элементов", () => {
    const rungs: LdRung[] = [
      { blocks: [[[{ kind: "nc", var: "Stop" }]]], coil: { kind: "out", var: "Q" } },
      { blocks: [[[{ kind: "no", var: "Start" }]]], coil: { kind: "out", var: "Lamp" } },
    ];
    const target = moveContact(rungs, { rung: 0, kind: "contact", block: 0, branch: 0, index: 0 }, { rung: 1, kind: "contact", block: 0, branch: 0, index: 0 });
    expect(rungs[0].blocks).toEqual([]);
    expect(rungs[1].blocks[0][0].map((contact) => contact.var)).toEqual(["Stop", "Start"]);
    expect(target).toEqual({ rung: 1, kind: "contact", block: 0, branch: 0, index: 0 });
  });
  it("сохраняет остальные условия ветви при параллельной вставке", () => {
    const rungs: LdRung[] = [{ blocks: [[[{ kind: "nc", var: "Stop" }, { kind: "no", var: "Start" }], [{ kind: "no", var: "Manual" }]]], coil: { kind: "out", var: "Q" } }];
    const target = insertParallel(rungs, { rung: 0, kind: "contact", block: 0, branch: 0, index: 1 });
    expect(rungs[0].blocks[0].map((branch) => branch.map((contact) => contact.var))).toEqual([["Stop", "Start"], ["Stop", ""], ["Manual"]]);
    expect(target).toEqual({ rung: 0, kind: "contact", block: 0, branch: 1, index: 1 });
  });
  it("корректно переставляет контакт внутри одной ветви", () => {
    const rungs: LdRung[] = [{ blocks: [[[{ kind: "no", var: "A" }, { kind: "no", var: "B" }, { kind: "no", var: "C" }]]], coil: { kind: "out", var: "Q" } }];
    moveContact(rungs, { rung: 0, kind: "contact", block: 0, branch: 0, index: 0 }, { rung: 0, kind: "contact", block: 0, branch: 0, index: 2 });
    expect(rungs[0].blocks[0][0].map((contact) => contact.var)).toEqual(["B", "A", "C"]);
  });
});
