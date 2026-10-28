import { Plus } from "lucide-react";
import { VAR_TYPES, type PlcVariable } from "@/lib/plc";
import { MiniButton, MiniInput, MiniSelect, RemoveButton } from "./controls";

/** Переменные графической программы: имя, тип, начальное значение. */
export function VariablesEditor({ value, onChange }: { value: PlcVariable[]; onChange: (v: PlcVariable[]) => void }) {
  const update = (i: number, patch: Partial<PlcVariable>) => onChange(value.map((v, j) => (j === i ? { ...v, ...patch } : v)));
  return (
    <div className="grid gap-2" data-testid="plc-variables">
      <div className="text-sm font-semibold">Переменные</div>
      {value.map((variable, i) => (
        <div key={i} className="flex flex-wrap items-center gap-1.5">
          <MiniInput className="w-32" aria-label="Имя переменной" value={variable.name} onChange={(e) => update(i, { name: e.target.value })} />
          <MiniSelect aria-label="Тип" value={variable.type} onChange={(e) => update(i, { type: e.target.value })}>
            {VAR_TYPES.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </MiniSelect>
          <MiniInput
            className="w-24"
            aria-label="Начальное значение"
            placeholder="нач. знач."
            value={variable.init ?? ""}
            onChange={(e) => update(i, { init: e.target.value })}
          />
          <RemoveButton label={`Удалить переменную ${variable.name}`} onClick={() => onChange(value.filter((_, j) => j !== i))} />
        </div>
      ))}
      <MiniButton className="justify-self-start" onClick={() => onChange([...value, { name: `Var${value.length + 1}`, type: "BOOL" }])}>
        <Plus aria-hidden /> Переменная
      </MiniButton>
    </div>
  );
}
