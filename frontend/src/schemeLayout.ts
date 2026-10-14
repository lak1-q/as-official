/** Раскладка ступени лестничной схемы: позиции слотов и проводов. Чистая функция, без DOM. */
import type { RungItem } from "./types";

export const SLOT_W = 100;
export const ROW_H = 104;
export const BASE_Y = 38; // линия провода внутри строки
export const PAD = 18; // отступ ветвей от вертикальных проводов
export const RAIL = 14; // шины питания слева и справа
export const EDGE = 18; // провод от шины до первого элемента

export type LayoutSlot = { id: string; x: number; y: number };
export type Wire = { x1: number; y1: number; x2: number; y2: number };
export type Layout = { width: number; height: number; slots: LayoutSlot[]; wires: Wire[]; rails: [number, number] };

function itemSize(item: RungItem): { w: number; h: number } {
  if (typeof item === "string") return { w: SLOT_W, h: ROW_H };
  const widths = item.parallel.map(sequenceWidth);
  return { w: Math.max(...widths) + 2 * PAD, h: item.parallel.length * ROW_H };
}

function sequenceWidth(ids: (RungItem | string)[]): number {
  return ids.reduce<number>((sum, item) => sum + itemSize(item as RungItem).w, 0);
}

function sequenceHeight(items: RungItem[]): number {
  return Math.max(...items.map((item) => itemSize(item).h));
}

export function layoutRung(rung: RungItem[]): Layout {
  const slots: LayoutSlot[] = [];
  const wires: Wire[] = [];
  const wire = (x1: number, y1: number, x2: number, y2: number) => {
    if (x1 !== x2 || y1 !== y2) wires.push({ x1, y1, x2, y2 });
  };

  /** Размещает элементы слева направо в полосе [x, x + width]; недостающую длину добирает проводом. */
  function place(items: (RungItem | string)[], x: number, y: number, width: number) {
    const offset = (width - sequenceWidth(items)) / 2;
    const baseline = y + BASE_Y;
    wire(x, baseline, x + offset, baseline);
    let cursor = x + offset;
    for (const item of items) {
      const { w } = itemSize(item as RungItem);
      if (typeof item === "string") {
        slots.push({ id: item, x: cursor, y });
        wire(cursor, baseline, cursor + w, baseline); // провод под символом
      } else {
        const left = cursor + PAD;
        const right = cursor + w - PAD;
        const lastBaseline = y + (item.parallel.length - 1) * ROW_H + BASE_Y;
        wire(cursor, baseline, left, baseline);
        wire(right, baseline, cursor + w, baseline);
        wire(left, baseline, left, lastBaseline);
        wire(right, baseline, right, lastBaseline);
        item.parallel.forEach((branch, index) => place(branch, left, y + index * ROW_H, right - left));
      }
      cursor += w;
    }
    wire(cursor, baseline, x + width, baseline);
  }

  const contentWidth = sequenceWidth(rung) + 2 * EDGE;
  const width = contentWidth + 2 * RAIL;
  const height = sequenceHeight(rung);
  place(rung, RAIL, 0, contentWidth);
  return { width, height, slots, wires, rails: [RAIL, width - RAIL] };
}

/** Разбивает подпись на строки не длиннее maxChars символов (по словам). */
export function wrapCaption(text: string, maxChars = 15, maxLines = 3): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (line && (line + " " + word).length > maxChars) {
      lines.push(line);
      line = word;
    } else {
      line = line ? line + " " + word : word;
    }
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    kept[maxLines - 1] = kept[maxLines - 1].replace(/.{0,1}$/, "…");
    return kept;
  }
  return lines;
}
