import { describe, expect, it } from "vitest";
import type { FbdModel, FbdNode } from "@/lib/plc";
import { changeFbdNode, duplicateFbdNetwork, fbdNodeAt, insertFbdBlock, removeFbdBlock, renameFbdTarget, replaceFbdBlock } from "./fbd-model";
import { declareFbdElements } from "./graphical-declarations";

const source: FbdNode = { kind: "op", op: "AND", args: [{ kind: "var", name: "Start" }, { kind: "var", name: "Permit" }] };

describe("Операции FBD над выбранной ветвью", () => {
  it("вставляет блок на вход, сохраняя исходную ветвь и соседние входы", () => {
    const result = insertFbdBlock(source, [0], "NOT");
    expect(fbdNodeAt(result, [0])).toEqual({ kind: "op", op: "NOT", args: [{ kind: "var", name: "Start" }] });
    expect(fbdNodeAt(result, [1])).toEqual({ kind: "var", name: "Permit" });
    expect(fbdNodeAt(source, [0])).toEqual({ kind: "var", name: "Start" });
    expect(removeFbdBlock(result, [0])).toEqual(source);
  });

  it("оборачивает выход сети, вызывая исходный FB только один раз", () => {
    const timer: FbdNode = { kind: "fb", type: "TON", instance: "Delay", output: "Q", inputs: { IN: source, PT: { kind: "const", value: "T#200ms" } } };
    const result = insertFbdBlock(timer, [], "NOT");
    expect(fbdNodeAt(result, [0])).toEqual(timer);
    expect(JSON.stringify(result).match(/"instance":"Delay"/g)).toHaveLength(1);
    expect(changeFbdNode(result, [0, "PT"], () => ({ kind: "const", value: "T#300ms" }))).not.toEqual(result);
  });

  it("заменяет тип блока, сохраняя порядок входов и совпадающие порты FB", () => {
    expect(replaceFbdBlock(source, "OR")).toEqual({ ...source, op: "OR" });
    const result = replaceFbdBlock({ kind: "fb", type: "TON", instance: "T1", output: "ET", inputs: { IN: source, PT: { kind: "const", value: "T#5s" } } }, "TOF");
    expect(result).toMatchObject({ kind: "fb", type: "TOF", instance: "", output: "ET", inputs: { IN: source, PT: { kind: "const", value: "T#5s" } } });
    const lowercase = replaceFbdBlock({ kind: "fb", type: "TON", instance: "T1", output: "Q", inputs: { in: source, pt: { kind: "const", value: "T#3s" } } }, "TOF");
    expect(lowercase).toMatchObject({ inputs: { IN: source, PT: { kind: "const", value: "T#3s" } } });
  });

  it("дублирует сеть с уникальным экземпляром FB и исправляет ссылки на его поля", () => {
    const model: FbdModel = { variables: [{ name: "Start", type: "BOOL" }], networks: [{ id: "network-1", target: "Ready", comment: "Пуск", expr: { kind: "fb", type: "TON", instance: "T1", output: "Q", inputs: { IN: { kind: "var", name: "Start" }, PT: { kind: "var", name: "T1.ET" } } } }] };
    const result = declareFbdElements(duplicateFbdNetwork(model, 0));
    expect(result.networks[1]).toMatchObject({ target: "Ready_copy1", comment: "Пуск", expr: { instance: "T1_copy1", inputs: { PT: { name: "T1_copy1.ET" } } } });
    expect(result.networks[1].id).toBeUndefined();
    expect(result.declarations).toContain("T1_copy1 : TON;");
    expect(model.networks).toHaveLength(1);
  });

  it("переименовывает выход сети вместе с явными связями ref", () => {
    const model: FbdModel = { variables: [], networks: [{ target: "Old", expr: source }, { target: "Other", expr: { kind: "ref", network: "old" } }] };
    expect(renameFbdTarget(model, 0, "New").networks[1].expr).toEqual({ kind: "ref", network: "New" });
  });
});
