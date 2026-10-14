import { BASE_Y, layoutRung, ROW_H, SLOT_W, wrapCaption } from "../schemeLayout";
import type { Scheme, SchemeElement, Symbol } from "../types";

export type SlotMark = "ok" | "bad" | "target";

type Props = {
  scheme: Pick<Scheme, "rung" | "slots" | "elements">;
  /** Что сейчас стоит в слотах: id слота → id элемента. */
  values: Record<string, string>;
  /** Слоты, которые нельзя менять (предзаполненные). */
  fixed?: Record<string, string>;
  activeSlot?: string | null;
  marks?: Record<string, SlotMark>;
  onSlotClick?: (slotId: string) => void;
  label: string;
};

export function SymbolShape({ symbol, cx, cy }: { symbol: Symbol; cx: number; cy: number }) {
  switch (symbol) {
    case "no":
    case "nc":
      return (
        <g className="sym">
          <rect x={cx - 9} y={cy - 16} width={18} height={32} className="sym-mask" />
          <line x1={cx - 8} y1={cy - 15} x2={cx - 8} y2={cy + 15} />
          <line x1={cx + 8} y1={cy - 15} x2={cx + 8} y2={cy + 15} />
          {symbol === "nc" && <line x1={cx - 14} y1={cy + 14} x2={cx + 14} y2={cy - 14} />}
        </g>
      );
    case "coil":
      return (
        <g className="sym">
          <circle cx={cx} cy={cy} r={16} className="sym-mask" />
          <path d={`M ${cx - 6} ${cy - 11} Q ${cx - 14} ${cy} ${cx - 6} ${cy + 11}`} fill="none" />
          <path d={`M ${cx + 6} ${cy - 11} Q ${cx + 14} ${cy} ${cx + 6} ${cy + 11}`} fill="none" />
        </g>
      );
    case "lamp":
      return (
        <g className="sym">
          <circle cx={cx} cy={cy} r={16} className="sym-mask" />
          <line x1={cx - 11} y1={cy - 11} x2={cx + 11} y2={cy + 11} />
          <line x1={cx - 11} y1={cy + 11} x2={cx + 11} y2={cy - 11} />
        </g>
      );
  }
}

export default function SchemeView({ scheme, values, fixed = {}, activeSlot, marks = {}, onSlotClick, label }: Props) {
  const layout = layoutRung(scheme.rung);
  const elements = new Map<string, SchemeElement>(scheme.elements.map((e) => [e.id, e]));

  return (
    <div className="scheme-scroll">
      <svg
        className="scheme"
        viewBox={`0 0 ${layout.width} ${layout.height}`}
        width={layout.width}
        role="img"
        aria-label={label}
        style={{ minWidth: layout.width * 0.8 }}
      >
        <g className="rails">
          {layout.rails.map((x) => (
            <line key={x} x1={x} y1={8} x2={x} y2={layout.height - 28} className="rail" />
          ))}
        </g>
        <g className="wires">
          {layout.wires.map((w, i) => (
            <line key={i} x1={w.x1} y1={w.y1} x2={w.x2} y2={w.y2} />
          ))}
        </g>
        {layout.slots.map((slot) => {
          const cx = slot.x + SLOT_W / 2;
          const cy = slot.y + BASE_Y;
          const elementId = values[slot.id] ?? fixed[slot.id];
          const element = elementId ? elements.get(elementId) : undefined;
          const isFixed = slot.id in fixed;
          const classes = ["slot", isFixed ? "slot-fixed" : "", activeSlot === slot.id ? "slot-active" : "", marks[slot.id] ? `slot-${marks[slot.id]}` : "", onSlotClick ? "slot-click" : ""]
            .filter(Boolean)
            .join(" ");
          const caption = wrapCaption(scheme.slots?.[slot.id] ?? "");
          return (
            <g
              key={slot.id}
              className={classes}
              data-slot={slot.id}
              data-element={element?.id ?? ""}
              role={onSlotClick ? "button" : undefined}
              aria-label={`${scheme.slots?.[slot.id] ?? slot.id}: ${element?.label ?? "пусто"}`}
              onClick={onSlotClick ? () => onSlotClick(slot.id) : undefined}
            >
              <rect x={slot.x + 4} y={slot.y + 2} width={SLOT_W - 8} height={ROW_H - 6} rx={10} className="slot-hit" />
              {element ? (
                <SymbolShape symbol={element.symbol} cx={cx} cy={cy} />
              ) : (
                <g>
                  <rect x={cx - 26} y={cy - 20} width={52} height={40} rx={8} className="slot-empty" />
                  <text x={cx} y={cy + 6} textAnchor="middle" className="slot-q">
                    ?
                  </text>
                </g>
              )}
              <text className="slot-caption" textAnchor="middle">
                {caption.map((line, i) => (
                  <tspan key={i} x={cx} y={slot.y + BASE_Y + 34 + i * 13}>
                    {line}
                  </tspan>
                ))}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
