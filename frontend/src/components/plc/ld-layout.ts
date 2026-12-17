import type { LdCoil, LdContact, LdModel } from "@/lib/plc";
import { LD_BLOCKS, outputsOf, type LdTarget } from "./ld-model";

export type LdPosition = { target: LdTarget; x: number; y: number; width: number; height: number; element: LdContact | LdCoil };
export type LdWire = { x1: number; x2: number; y1: number; y2: number };
export type LdNetworkLayout = { index: number; top: number; height: number; positions: LdPosition[]; wires: LdWire[]; insertions: { x: number; y: number; block: number }[] };
const CONTACT_WIDTH = 112, BRANCH_HEIGHT = 74;
function blockWidth(block: LdContact[][]) { return Math.max(1, ...block.map((branch) => branch.length)) * CONTACT_WIDTH + (block.length > 1 ? 32 : 0); }
function outputHeight(coil: LdCoil) { return LD_BLOCKS[coil.kind] ? Math.max(2, LD_BLOCKS[coil.kind]!.inputs.length) * 28 + 42 : BRANCH_HEIGHT; }

/** Координаты и соединения вычисляются из логической структуры, без свободных разрывов проводов. */
export function layoutLd(model: LdModel) {
  const width = Math.max(760, ...model.rungs.map((rung) => 100 + rung.blocks.reduce((sum, block) => sum + blockWidth(block), 0) + (outputsOf(rung).some((coil) => LD_BLOCKS[coil.kind]) ? 270 : 140)));
  let top = 8;
  const networks: LdNetworkLayout[] = model.rungs.map((rung, index) => {
    const positions: LdPosition[] = [], wires: LdWire[] = [], insertions: LdNetworkLayout["insertions"] = [];
    const baseline = top + 62;
    const line = (x1: number, y1: number, x2: number, y2: number) => { if (x1 !== x2 || y1 !== y2) wires.push({ x1, y1, x2, y2 }); };
    let x = 64;
    line(46, baseline, x, baseline);
    insertions.push({ x: 54, y: baseline, block: -1 });
    let contactHeight = BRANCH_HEIGHT;
    rung.blocks.forEach((block, b) => {
      const span = blockWidth(block), parallel = block.length > 1;
      const left = x + (parallel ? 16 : 0), right = x + span - (parallel ? 16 : 0);
      line(x, baseline, left, baseline);
      if (parallel) {
        line(left, baseline, left, baseline + (block.length - 1) * BRANCH_HEIGHT);
        line(right, baseline, right, baseline + (block.length - 1) * BRANCH_HEIGHT);
      }
      block.forEach((branch, br) => {
        const y = baseline + br * BRANCH_HEIGHT;
        let cursor = left;
        branch.forEach((contact, c) => {
          const cx = left + c * CONTACT_WIDTH + CONTACT_WIDTH / 2;
          line(cursor, y, cx - 12, y);
          positions.push({ target: { rung: index, kind: "contact", block: b, branch: br, index: c }, x: cx, y, width: CONTACT_WIDTH, height: 58, element: contact });
          cursor = cx + 12;
        });
        line(cursor, y, right, y);
      });
      contactHeight = Math.max(contactHeight, block.length * BRANCH_HEIGHT);
      x += span;
      line(right, baseline, x, baseline);
      insertions.push({ x: x + 8, y: baseline, block: b });
    });
    const outputs = outputsOf(rung);
    const hasBlock = outputs.some((coil) => LD_BLOCKS[coil.kind]);
    const outputStart = width - (hasBlock ? 260 : 138);
    const junction = Math.max(x + 12, outputStart - 20);
    line(x, baseline, junction, baseline);
    let outputY = baseline, bottom = baseline;
    outputs.forEach((coil, c) => {
      const isBlock = !!LD_BLOCKS[coil.kind];
      const cx = isBlock ? outputStart + 100 : width - 86;
      const half = isBlock ? 56 : 18;
      line(junction, outputY, cx - half, outputY);
      line(cx + half, outputY, width - 24, outputY);
      const height = outputHeight(coil);
      positions.push({ target: { rung: index, kind: "coil", index: c }, x: cx, y: outputY, width: isBlock ? 220 : 104, height, element: coil });
      bottom = outputY;
      outputY += height;
    });
    line(junction, baseline, junction, bottom);
    const height = Math.max(contactHeight + 58, outputY - baseline + 40);
    const network = { index, top, height, positions, wires, insertions };
    top += height;
    return network;
  });
  return { width, height: Math.max(top + 12, 200), networks, rails: [46, width - 24] };
}
