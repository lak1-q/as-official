import { useEffect, useMemo, useState } from "react";
import SchemeView, { SymbolShape, type SlotMark } from "../components/SchemeView";
import { layoutRung } from "../schemeLayout";
import type { BuildSchemePayload } from "../types";
import type { ExerciseProps } from "./types";

export default function BuildScheme({ payload, locked, result, onChange }: ExerciseProps<BuildSchemePayload>) {
  const fixed = payload.filled ?? {};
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
    <div className="build">
      <SchemeView
        scheme={payload}
        values={values}
        fixed={fixed}
        activeSlot={activeSlot}
        marks={marks}
        onSlotClick={tapSlot}
        label="Схема, которую нужно собрать"
      />
      <p className="hint">Выберите элемент и коснитесь слота (или наоборот). Коснитесь заполненного слота, чтобы очистить его.</p>
      <div className="palette" role="group" aria-label="Элементы схемы">
        {payload.elements.map((element) => (
          <button
            key={element.id}
            type="button"
            data-element={element.id}
            className={`palette-item ${activeElement === element.id ? "selected" : ""}`}
            disabled={locked}
            onClick={() => tapElement(element.id)}
          >
            <svg viewBox="0 0 48 44" width="48" height="44" aria-hidden>
              <line x1="0" y1="22" x2="48" y2="22" className="wire-mini" />
              <SymbolShape symbol={element.symbol} cx={24} cy={22} />
            </svg>
            <span>{element.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
