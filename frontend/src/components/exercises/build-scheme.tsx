import { cn } from "cn";
import { useEffect, useMemo, useState } from "react";
import { SchemeView, SymbolShape, type SlotMark } from "@/components/scheme-view";
import { layoutRung } from "@/lib/schemeLayout";
import type { BuildSchemePayload } from "@/lib/types";
import { optionVariants } from "./option-button";
import type { ExerciseProps } from "./types";

export function BuildScheme({ payload, locked, result, onChange }: ExerciseProps<BuildSchemePayload>) {
  const fixed = useMemo(() => payload.filled ?? {}, [payload.filled]);
  const editable = useMemo(
    () => layoutRung(payload.rung).slots.map((s) => s.id).filter((id) => !(id in fixed)),
    [payload.rung, fixed],
  );
  const [values, setValues] = useState<Record<string, string>>({});
  const [activeSlot, setActiveSlot] = useState<string | null>(null);
  const [activeElement, setActiveElement] = useState<string | null>(null);

  useEffect(() => {
    onChange(editable.every((id) => values[id]) ? { slots: values } : null);
  }, [values, editable, onChange]);

  const place = (slot: string, element: string) => {
    setValues((v) => ({ ...v, [slot]: element }));
    setActiveSlot(null);
    setActiveElement(null);
  };

  const tapSlot = (slot: string) => {
    if (locked || slot in fixed) return;
    if (activeElement) return place(slot, activeElement);
    if (values[slot]) {
      setValues(({ [slot]: _removed, ...rest }) => rest);
      return;
    }
    setActiveSlot(activeSlot === slot ? null : slot);
  };

  const tapElement = (element: string) => {
    if (locked) return;
    if (activeSlot) return place(activeSlot, element);
    setActiveElement(activeElement === element ? null : element);
  };

  const marks: Record<string, SlotMark> = {};
  if (result) for (const id of editable) marks[id] = result.correct ? "ok" : "bad";

  return (
    <div className="grid gap-3">
      <SchemeView
        scheme={payload}
        values={values}
        fixed={fixed}
        activeSlot={activeSlot}
        marks={marks}
        onSlotClick={tapSlot}
        label="Схема, которую нужно собрать"
      />
      <p className="text-sm text-muted-foreground">
        Выберите элемент и коснитесь слота (или наоборот). Коснитесь заполненного слота, чтобы очистить его.
      </p>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(9rem,1fr))] gap-2.5" role="group" aria-label="Элементы схемы">
        {payload.elements.map((element) => (
          <button
            key={element.id}
            type="button"
            data-element={element.id}
            aria-pressed={activeElement === element.id}
            className={cn(
              optionVariants({ state: activeElement === element.id ? "selected" : "idle" }),
              "flex-col justify-center gap-1 text-center text-sm",
            )}
            disabled={locked}
            onClick={() => tapElement(element.id)}
          >
            <svg viewBox="0 0 48 44" width="48" height="44" aria-hidden>
              <line x1="0" y1="22" x2="48" y2="22" className="stroke-muted-foreground stroke-2" />
              <SymbolShape symbol={element.symbol} cx={24} cy={22} />
            </svg>
            <span>{element.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
