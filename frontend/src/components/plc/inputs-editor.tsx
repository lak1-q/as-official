import { Plus } from "lucide-react";
import type { PlcInput } from "@/lib/plc";
import { MiniButton, MiniInput, RemoveButton, Suggestions } from "./controls";

/** Расписание входов симуляции: с какого цикла переменная получает значение. */
export function InputsEditor({ value, onChange, names, compact = false }: { value: PlcInput[]; onChange: (v: PlcInput[]) => void; names: string[]; compact?: boolean }) {
  const update = (i: number, patch: Partial<PlcInput>) => onChange(value.map((v, j) => (j === i ? { ...v, ...patch } : v)));
  return (
    <div className="grid gap-2" data-testid="plc-inputs">
      <div className="text-sm font-semibold">Входы по циклам</div>
      <p className="text-xs text-muted-foreground">С указанного цикла переменная получает значение и сохраняет его, пока его не изменит программа или следующая строка.</p>
      <Suggestions id="plc-input-names" names={names} />
      {compact && value.length > 0 && <div className="grid grid-cols-[44px_minmax(0,1fr)_68px_24px] gap-1 text-[0.65rem] text-muted-foreground"><span>Цикл</span><span>Переменная</span><span>Значение</span><span /></div>}
      {value.map((input, i) => (
        <div key={i} className={compact ? "grid min-w-0 grid-cols-[44px_minmax(0,1fr)_68px_24px] items-center gap-1 text-sm" : "flex flex-wrap items-center gap-1.5 text-sm"}>
          {!compact && <span className="text-muted-foreground">цикл</span>}
          <MiniInput
            type="number"
            min={0}
            className={compact ? "w-full px-1" : "w-16"}
            aria-label="Цикл"
            value={input.cycle}
            onChange={(e) => update(i, { cycle: Math.max(0, Number(e.target.value)) })}
          />
          <MiniInput className={compact ? "w-full px-1" : "w-28"} list="plc-input-names" aria-label="Переменная" value={input.name} onChange={(e) => update(i, { name: e.target.value })} />
          {!compact && <span className="text-muted-foreground">:=</span>}
          <MiniInput className={compact ? "w-full px-1" : "w-24"} aria-label="Значение" value={input.value} onChange={(e) => update(i, { value: e.target.value })} />
          <RemoveButton label="Удалить вход" onClick={() => onChange(value.filter((_, j) => j !== i))} />
        </div>
      ))}
      <MiniButton
        className="justify-self-start"
        onClick={() => onChange([...value, { cycle: value.length ? value[value.length - 1].cycle + 1 : 0, name: names[0] ?? "", value: "TRUE" }])}
      >
        <Plus aria-hidden /> Вход
      </MiniButton>
    </div>
  );
}
