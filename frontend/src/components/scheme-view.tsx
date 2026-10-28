import { cn } from "cn";
import { BASE_Y, layoutRung, ROW_H, SLOT_W, wrapCaption } from "@/lib/schemeLayout";
import type { Scheme, SchemeElement, SchemeSymbol } from "@/lib/types";

export type SlotMark = "ok" | "bad";

type Props = {
  scheme: Pick<Scheme, "rung" | "slots" | "elements" | "rails">;
  /** Что сейчас стоит в слотах: id слота → id элемента. */
  values: Record<string, string>;
  /** Слоты, которые нельзя менять (предзаполненные). */
  fixed?: Record<string, string>;
  activeSlot?: string | null;
  marks?: Record<string, SlotMark>;
  onSlotClick?: (slotId: string) => void;
  label: string;
};

const STROKE = "fill-none stroke-foreground stroke-3 [stroke-linecap:round]";

export function SymbolShape({ symbol, cx, cy }: { symbol: SchemeSymbol; cx: number; cy: number }) {
  switch (symbol) {
    case "no":
    case "nc":
      return (
        <g className={STROKE}>
          <rect x={cx - 9} y={cy - 16} width={18} height={32} className="fill-card stroke-none" />
          <line x1={cx - 8} y1={cy - 15} x2={cx - 8} y2={cy + 15} />
          <line x1={cx + 8} y1={cy - 15} x2={cx + 8} y2={cy + 15} />
          {symbol === "nc" && <line x1={cx - 14} y1={cy + 14} x2={cx + 14} y2={cy - 14} />}
        </g>
      );
    case "coil":
      return (
        <g className={STROKE}>
          <circle cx={cx} cy={cy} r={16} className="fill-card stroke-none" />
          <path d={`M ${cx - 6} ${cy - 11} Q ${cx - 14} ${cy} ${cx - 6} ${cy + 11}`} />
          <path d={`M ${cx + 6} ${cy - 11} Q ${cx + 14} ${cy} ${cx + 6} ${cy + 11}`} />
        </g>
      );
    case "lamp":
      return (
        <g className={STROKE}>
          <circle cx={cx} cy={cy} r={16} className="fill-card stroke-none" />
          <line x1={cx - 11} y1={cy - 11} x2={cx + 11} y2={cy + 11} />
          <line x1={cx - 11} y1={cy + 11} x2={cx + 11} y2={cy - 11} />
        </g>
      );
    case "resistor":
      return (
        <g className={STROKE}>
          <rect x={cx - 16} y={cy - 6} width={32} height={12} className="fill-card" />
        </g>
      );
    case "capacitor":
      return (
        <g className={STROKE}>
          <rect x={cx - 4} y={cy - 3} width={8} height={6} className="fill-card stroke-none" />
          <line x1={cx - 4} y1={cy - 14} x2={cx - 4} y2={cy + 14} />
          <line x1={cx + 4} y1={cy - 14} x2={cx + 4} y2={cy + 14} />
        </g>
      );
    case "inductor":
      return (
        <g className={STROKE}>
          <rect x={cx - 16} y={cy - 2} width={32} height={4} className="fill-card stroke-none" />
          <path d={`M ${cx - 16} ${cy} a 4 4 0 0 1 8 0 a 4 4 0 0 1 8 0 a 4 4 0 0 1 8 0 a 4 4 0 0 1 8 0`} />
        </g>
      );
    case "fuse":
      return (
        <g className={STROKE}>
          <rect x={cx - 15} y={cy - 6} width={30} height={12} className="fill-card" />
          <line x1={cx - 15} y1={cy} x2={cx + 15} y2={cy} />
        </g>
      );
    case "switch":
      return (
        <g className={STROKE}>
          <rect x={cx - 14} y={cy - 3} width={28} height={6} className="fill-card stroke-none" />
          <line x1={cx - 14} y1={cy} x2={cx + 12} y2={cy - 12} />
          <line x1={cx + 14} y1={cy} x2={cx + 14} y2={cy - 5} />
        </g>
      );
    case "diode":
    case "led":
    case "diode_rev":
    case "led_rev": {
      // Анод слева (ток от левой шины к правой проходит), «_rev» — зеркально.
      const reversed = symbol.endsWith("_rev");
      return (
        <g className={STROKE} transform={reversed ? `translate(${2 * cx} 0) scale(-1 1)` : undefined}>
          <polygon points={`${cx - 9},${cy - 10} ${cx - 9},${cy + 10} ${cx + 8},${cy}`} className="fill-card" />
          <line x1={cx + 8} y1={cy - 10} x2={cx + 8} y2={cy + 10} />
          {symbol.startsWith("led") && (
            <g className="stroke-2">
              <path d={`M ${cx} ${cy - 12} l 6 -7 m -4 0 h 4 v 4`} />
              <path d={`M ${cx + 6} ${cy - 10} l 6 -7 m -4 0 h 4 v 4`} />
            </g>
          )}
        </g>
      );
    }
  }
}

/** Отступ сверху под подписи шин питания. */
const RAILS_TOP = 18;

export function SchemeView({ scheme, values, fixed = {}, activeSlot, marks = {}, onSlotClick, label }: Props) {
  const layout = layoutRung(scheme.rung);
  const elements = new Map<string, SchemeElement>(scheme.elements.map((e) => [e.id, e]));
  const top = scheme.rails ? -RAILS_TOP : 0;

  return (
    <div className="overflow-x-auto rounded-xl border bg-card p-2">
      <svg
        className="mx-auto block h-auto max-w-full"
        viewBox={`0 ${top} ${layout.width} ${layout.height - top}`}
        width={layout.width}
        role="img"
        aria-label={label}
        style={{ minWidth: layout.width * 0.8 }}
      >
        <g className="stroke-foreground stroke-5 [stroke-linecap:round]">
          {layout.rails.map((x) => (
            <line key={x} x1={x} y1={8} x2={x} y2={layout.height - 28} />
          ))}
        </g>
        {scheme.rails && (
          <g className="fill-foreground text-[12px] font-semibold" data-testid="scheme-rails">
            {layout.rails.map((x, i) => (
              <text key={x} x={x} y={-4} textAnchor={i === 0 ? "start" : "end"}>
                {scheme.rails![i]}
              </text>
            ))}
          </g>
        )}
        <g className="stroke-muted-foreground stroke-[2.5] [stroke-linecap:round]">
          {layout.wires.map((w, i) => (
            <line key={i} x1={w.x1} y1={w.y1} x2={w.x2} y2={w.y2} />
          ))}
        </g>
        {layout.slots.map((slot) => {
          const cx = slot.x + SLOT_W / 2;
          const cy = slot.y + BASE_Y;
          const elementId = values[slot.id] ?? fixed[slot.id];
          const element = elementId ? elements.get(elementId) : undefined;
          const mark = marks[slot.id];
          const caption = wrapCaption(scheme.slots?.[slot.id] ?? "");
          return (
            <g
              key={slot.id}
              className={cn("group", onSlotClick && "cursor-pointer")}
              data-scheme-slot={slot.id}
              data-element={element?.id ?? ""}
              role={onSlotClick ? "button" : undefined}
              aria-label={`${scheme.slots?.[slot.id] ?? slot.id}: ${element?.label ?? "пусто"}`}
              onClick={onSlotClick ? () => onSlotClick(slot.id) : undefined}
            >
              <rect
                x={slot.x + 4}
                y={slot.y + 2}
                width={SLOT_W - 8}
                height={ROW_H - 6}
                rx={10}
                className={cn(
                  "fill-transparent stroke-transparent stroke-2 transition-colors",
                  onSlotClick && "group-hover:fill-primary/8",
                  activeSlot === slot.id && "fill-primary/15 stroke-primary",
                  mark === "ok" && "fill-success/15 stroke-success",
                  mark === "bad" && "fill-destructive/15 stroke-destructive",
                )}
              />
              {element ? (
                <SymbolShape symbol={element.symbol} cx={cx} cy={cy} />
              ) : (
                <g>
                  <rect
                    x={cx - 26}
                    y={cy - 20}
                    width={52}
                    height={40}
                    rx={8}
                    className="fill-background stroke-muted-foreground/50 stroke-2 [stroke-dasharray:5_4]"
                  />
                  <text x={cx} y={cy + 7} textAnchor="middle" className="fill-muted-foreground/70 text-[22px] font-bold">
                    ?
                  </text>
                </g>
              )}
              <text textAnchor="middle" className="fill-muted-foreground text-[11px] font-medium">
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
