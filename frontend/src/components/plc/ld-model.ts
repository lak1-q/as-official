import type { LdCoil, LdCoilKind, LdContact, LdModel, LdRung } from "@/lib/plc";

export type LdTarget = { rung: number; kind: "network" } | { rung: number; kind: "contact"; block: number; branch: number; index: number } | { rung: number; kind: "coil"; index: number } | { rung: number; kind: "wire"; block: number };
export type LdBlockDefinition = { name: string; inputs: string[]; outputs: string[] };
export const LD_BLOCKS: Partial<Record<LdCoilKind, LdBlockDefinition>> = {
  ton: { name: "TON", inputs: ["IN", "PT"], outputs: ["Q", "ET"] },
  tof: { name: "TOF", inputs: ["IN", "PT"], outputs: ["Q", "ET"] },
  tp: { name: "TP", inputs: ["IN", "PT"], outputs: ["Q", "ET"] },
  ctu: { name: "CTU", inputs: ["CU", "R", "PV"], outputs: ["Q", "CV"] },
  ctd: { name: "CTD", inputs: ["CD", "LD", "PV"], outputs: ["Q", "CV"] },
  ctud: { name: "CTUD", inputs: ["CU", "CD", "R", "LD", "PV"], outputs: ["QU", "QD", "CV"] },
  r_trig: { name: "R_TRIG", inputs: ["CLK"], outputs: ["Q"] },
  f_trig: { name: "F_TRIG", inputs: ["CLK"], outputs: ["Q"] },
  sr: { name: "SR", inputs: ["S1", "R"], outputs: ["Q1"] },
  rs: { name: "RS", inputs: ["S", "R1"], outputs: ["Q1"] },
};
export const CONTACT_TYPES: Record<LdContact["kind"], string> = { no: "Нормально открытый", nc: "Нормально закрытый", p: "Положительный фронт", n: "Отрицательный фронт" };
export const COIL_TYPES: Record<LdCoilKind, string> = {
  out: "Катушка", neg: "Инверсная катушка", set: "Установка (S)", reset: "Сброс (R)",
  ...Object.fromEntries(Object.entries(LD_BLOCKS).map(([key, value]) => [key, value.name])),
} as Record<LdCoilKind, string>;
export const outputsOf = (rung: LdRung): LdCoil[] => [rung.coil, ...(rung.coils ?? [])];
export function setOutputs(rung: LdRung, outputs: LdCoil[]) {
  rung.coil = outputs[0] ?? { kind: "out", var: "" };
  rung.coils = outputs.slice(1);
}
export function pinValue(coil: LdCoil, pin: string): string {
  return coil.inputs?.[pin.toLowerCase()] ?? (pin === "PT" ? coil.pt ?? "T#1s" : pin === "PV" ? coil.pv ?? "10" : pin === "R" ? coil.reset || "FALSE" : "FALSE");
}
export function selectedElement(model: LdModel, target: LdTarget): LdContact | LdCoil | undefined {
  const rung = model.rungs[target.rung];
  if (!rung) return;
  return target.kind === "coil" ? outputsOf(rung)[target.index] : target.kind === "contact" ? rung.blocks[target.block]?.[target.branch]?.[target.index] : undefined;
}
export function insertContact(rungs: LdRung[], target: LdTarget, kind: LdContact["kind"]): LdTarget {
  const rung = rungs[target.rung];
  const contact: LdContact = { kind, var: "" };
  if (target.kind === "contact" && rung.blocks[target.block]?.[target.branch]) {
    rung.blocks[target.block][target.branch].splice(target.index, 0, contact);
    return target;
  }
  const block = target.kind === "wire" ? target.block + 1 : rung.blocks.length;
  rung.blocks.splice(block, 0, [[contact]]);
  return { rung: target.rung, kind: "contact", block, branch: 0, index: 0 };
}
export function insertParallel(rungs: LdRung[], target: LdTarget): LdTarget {
  const rung = rungs[target.rung];
  const blockIndex = target.kind === "contact" ? target.block : Math.max(0, rung.blocks.length - 1);
  const block = rung.blocks[blockIndex];
  if (!block) return insertContact(rungs, target, "no");
  if (target.kind === "contact" && block.length === 1) {
    const branch = block[0];
    const before = branch.slice(0, target.index), after = branch.slice(target.index + 1);
    const replacement: LdContact[][][] = [];
    if (before.length) replacement.push([before]);
    replacement.push([[branch[target.index]], [{ kind: "no", var: "" }]]);
    if (after.length) replacement.push([after]);
    rung.blocks.splice(blockIndex, 1, ...replacement);
    return { rung: target.rung, kind: "contact", block: blockIndex + (before.length ? 1 : 0), branch: 1, index: 0 };
  }
  if (target.kind === "contact") {
    const branch = structuredClone(block[target.branch]);
    branch[target.index] = { kind: "no", var: "" };
    block.splice(target.branch + 1, 0, branch);
    return { ...target, branch: target.branch + 1 };
  }
  block.push([{ kind: "no", var: "" }]);
  return { rung: target.rung, kind: "contact", block: blockIndex, branch: block.length - 1, index: 0 };
}
export function removeTarget(rungs: LdRung[], target: LdTarget) {
  const rung = rungs[target.rung];
  if (!rung) return;
  if (target.kind === "network") rungs.splice(target.rung, 1);
  if (target.kind === "contact") {
    rung.blocks[target.block]?.[target.branch]?.splice(target.index, 1);
    rung.blocks = rung.blocks.map((block) => block.filter((branch) => branch.length)).filter((block) => block.length);
  }
  if (target.kind === "coil") setOutputs(rung, outputsOf(rung).filter((_, index) => index !== target.index));
}
export function moveContact(rungs: LdRung[], from: LdTarget, to: LdTarget): LdTarget | undefined {
  if (from.kind !== "contact" || !rungs[to.rung]) return;
  if (JSON.stringify(from) === JSON.stringify(to)) return from;
  const source = rungs[from.rung]?.blocks[from.block]?.[from.branch];
  const item = source?.[from.index];
  if (!item) return;
  source.splice(from.index, 1);
  if (to.kind === "contact") {
    const branch = rungs[to.rung].blocks[to.block][to.branch];
    const index = to.index - (source === branch && from.index < to.index ? 1 : 0);
    branch.splice(index, 0, item);
  } else {
    const block = to.kind === "wire" ? to.block + 1 : rungs[to.rung].blocks.length;
    rungs[to.rung].blocks.splice(block, 0, [[item]]);
  }
  for (const rung of rungs) rung.blocks = rung.blocks.map((block) => block.filter((branch) => branch.length)).filter((block) => block.length);
  for (let r = 0; r < rungs.length; r++) for (let b = 0; b < rungs[r].blocks.length; b++) for (let br = 0; br < rungs[r].blocks[b].length; br++) {
    const index = rungs[r].blocks[b][br].indexOf(item);
    if (index >= 0) return { rung: r, kind: "contact", block: b, branch: br, index };
  }
}

export function canDrop(model: LdModel, from: LdTarget, to: LdTarget): boolean {
  if (!model.rungs[to.rung] || JSON.stringify(from) === JSON.stringify(to)) return false;
  if (from.kind === "contact" || from.kind === "network") return true;
  if (from.kind === "coil") return to.kind === "coil" || to.kind === "network" || to.kind === "wire" && to.block === model.rungs[to.rung].blocks.length - 1;
  return false;
}
