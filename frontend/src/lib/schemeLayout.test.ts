import { describe, expect, it } from "vitest";
import { layoutRung, ROW_H, SLOT_W, wrapCaption } from "./schemeLayout";

describe("layoutRung", () => {
  it("раскладывает последовательные слоты слева направо без перекрытий", () => {
    const layout = layoutRung(["a", "b", "out"]);
    expect(layout.slots.map((s) => s.id)).toEqual(["a", "b", "out"]);
    const xs = layout.slots.map((s) => s.x);
    expect(xs[1] - xs[0]).toBe(SLOT_W);
    expect(xs[2] - xs[1]).toBe(SLOT_W);
    expect(layout.height).toBe(ROW_H);
    expect(layout.slots.every((s) => s.y === 0)).toBe(true);
  });

  it("параллельные ветви идут друг под другом и увеличивают высоту", () => {
    const layout = layoutRung([{ parallel: [["a"], ["b"]] }, "out"]);
    const byId = Object.fromEntries(layout.slots.map((s) => [s.id, s]));
    expect(byId.a.x).toBe(byId.b.x);
    expect(byId.b.y - byId.a.y).toBe(ROW_H);
    expect(layout.height).toBe(2 * ROW_H);
    expect(byId.out.x).toBeGreaterThan(byId.a.x + SLOT_W - 1);
  });

  it("схема пуска с самоблокировкой помещает все 4 слота внутрь шин", () => {
    const layout = layoutRung(["stop", { parallel: [["start"], ["hold"]] }, "coil"]);
    expect(layout.slots).toHaveLength(4);
    const [left, right] = layout.rails;
    for (const slot of layout.slots) {
      expect(slot.x).toBeGreaterThan(left);
      expect(slot.x + SLOT_W).toBeLessThan(right);
    }
    expect(layout.width).toBeGreaterThan(right);
  });

  it("не создаёт проводов нулевой длины", () => {
    const layout = layoutRung(["a"]);
    expect(layout.wires.every((w) => w.x1 !== w.x2 || w.y1 !== w.y2)).toBe(true);
  });
});

describe("wrapCaption", () => {
  it("переносит по словам", () => {
    expect(wrapCaption("Контакт KM (самоблокировка)", 15)).toEqual(["Контакт KM", "(самоблокировка)"]);
  });

  it("ограничивает число строк", () => {
    const lines = wrapCaption("один два три четыре пять шесть семь восемь девять", 8, 2);
    expect(lines).toHaveLength(2);
    expect(lines[1].endsWith("…")).toBe(true);
  });
});
