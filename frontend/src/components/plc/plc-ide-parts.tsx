import { useRef, useState, type ReactNode } from "react";
import { cn } from "cn";
import { ChevronDown, CircleAlert, Info } from "lucide-react";
import type { PlcError, PlcResult, PlcSymbol } from "@/lib/plc";

export function IdeTool({ label, shortcut, onClick, disabled, active, children }: { label: string; shortcut?: string; onClick: () => void; disabled?: boolean; active?: boolean; children: ReactNode }) {
  return <button type="button" className={cn("plc-tool", active && "is-active")} aria-label={label} title={label + (shortcut ? ` (${shortcut})` : "")} disabled={disabled} onClick={onClick}>{children}</button>;
}

export function IdeMenu({ label, children }: { label: string; children: ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null);
  return <details className="plc-menu" ref={ref} onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false; }} onKeyDown={(event) => { if (event.key === "Escape" && ref.current) { ref.current.open = false; ref.current.querySelector("summary")?.focus(); } }}>
    <summary>{label}</summary><div className="plc-menu-popup" onClick={(event) => { if ((event.target as Element).closest("button:not(:disabled)") && ref.current) ref.current.open = false; }}>{children}</div>
  </details>;
}

export function MenuCommand({ children, shortcut, onClick, disabled }: { children: ReactNode; shortcut?: string; onClick: () => void; disabled?: boolean }) {
  return <button type="button" onClick={onClick} disabled={disabled}>{children}{shortcut && <kbd>{shortcut}</kbd>}</button>;
}

export function IdeSplitter({ orientation, value, onChange, min, max, label, reverse = false }: { orientation: "horizontal" | "vertical"; value: number; onChange: (value: number) => void; min: number; max: number; label: string; reverse?: boolean }) {
  const drag = useRef<{ at: number; value: number } | undefined>(undefined);
  const apply = (next: number) => onChange(Math.round(Math.max(min, Math.min(max, next))));
  return <div className={cn("plc-splitter", orientation)} role="separator" aria-label={label} aria-orientation={orientation} aria-valuemin={min} aria-valuemax={max} aria-valuenow={value} tabIndex={0}
    onPointerDown={(event) => { drag.current = { at: orientation === "vertical" ? event.clientX : event.clientY, value }; event.currentTarget.setPointerCapture(event.pointerId); event.preventDefault(); }}
    onPointerMove={(event) => { if (drag.current) apply(drag.current.value + ((orientation === "vertical" ? event.clientX : event.clientY) - drag.current.at) * (reverse ? -1 : 1)); }}
    onPointerUp={() => { drag.current = undefined; }} onPointerCancel={() => { drag.current = undefined; }}
    onKeyDown={(event) => { if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) { event.preventDefault(); apply(event.key === "Home" ? min : event.key === "End" ? max : value + (["ArrowLeft", "ArrowUp"].includes(event.key) ? -10 : 10)); } }} />;
}

export function valueText(value: unknown): string {
  return value === true ? "TRUE" : value === false ? "FALSE" : value == null ? "—" : String(value);
}

export function VariableWriter({ symbols, onWrite, disabled, notice }: { symbols: PlcSymbol[]; onWrite: (name: string, value: string) => void; disabled: boolean; notice: string }) {
  const [selected, setSelected] = useState("");
  const [value, setValue] = useState("");
  const writable = symbols.filter((symbol) => symbol.input && !symbol.constant);
  const name = writable.some((symbol) => symbol.name === selected) ? selected : writable[0]?.name ?? "";
  const boolean = writable.find((symbol) => symbol.name === name)?.type === "BOOL";
  return <form className="plc-variable-writer" aria-label="Изменение переменной" onSubmit={(event) => { event.preventDefault(); if (name && !disabled) onWrite(name, boolean ? value || "TRUE" : value); }}>
    <fieldset disabled={disabled || !writable.length}>
      <label>Переменная<select aria-label="Переменная для записи" value={name} onChange={(event) => { setSelected(event.target.value); setValue(""); }}>{writable.map((symbol) => <option key={symbol.name} value={symbol.name}>{symbol.name} · {symbol.type}</option>)}</select></label>
      <label>Новое значение{boolean ? <select aria-label="Новое значение" value={value || "TRUE"} onChange={(event) => setValue(event.target.value)}><option>TRUE</option><option>FALSE</option></select> : <input aria-label="Новое значение" value={value} maxLength={2000} onChange={(event) => setValue(event.target.value)} />}</label>
      <button type="submit">Записать</button>
    </fieldset>
    <p role="status">{notice || (disabled ? "Запустите симуляцию или выполните один цикл для записи значений." : "Однократная запись перед следующим циклом. Программа может изменить значение.")}</p>
  </form>;
}

export function WatchTable({ result, cycle, symbols }: { result?: PlcResult; cycle: number; symbols: PlcSymbol[] }) {
  const [filter, setFilter] = useState("");
  const row = result?.rows?.[cycle];
  const names = result?.columns?.slice(2) ?? symbols.map((s) => s.name);
  const types = new Map(symbols.map((s) => [s.name.toLowerCase(), s.type]));
  return <div className="plc-watch" data-testid="plc-watch">
    <div className="plc-pane-title">Наблюдение <span>{row ? `Цикл ${row[0]}` : "Нет значений"}</span></div>
    <label className="plc-watch-filter"><span className="sr-only">Найти переменную</span><input placeholder="Найти переменную…" value={filter} onChange={(event) => setFilter(event.target.value)} /></label>
    <table><thead><tr><th>Выражение</th><th>Значение</th></tr></thead><tbody>
      {names.filter((name) => name.toLowerCase().includes(filter.toLowerCase())).map((name) => {
        const col = result?.columns?.indexOf(name) ?? -1;
        const value = col >= 0 ? row?.[col] : undefined;
        const previous = result?.rows?.[cycle - 1]?.[col];
        return <tr key={name}><td title={types.get(name.toLowerCase())}>{name}<small>{types.get(name.toLowerCase())}</small></td><td className={cn(value === true && "plc-true", previous !== undefined && value !== previous && "plc-changed")}>{valueText(value)}</td></tr>;
      })}
      {!names.length && <tr><td colSpan={2}>Соберите программу, чтобы увидеть переменные.</td></tr>}
    </tbody></table>
  </div>;
}

export function Messages({ result, error, pending, built, onReveal }: { result?: PlcResult; error?: string; pending: boolean; built: boolean; onReveal: (error: PlcError) => void }) {
  const errors = [...(result?.errors ?? []), ...(result?.runtime_error ? [{ ...result.runtime_error, col: 1 }] : [])];
  return <div className="plc-messages" aria-live="polite" data-testid="plc-messages">
    <div className="plc-message-heading"><span>Описание</span><span>Объект / позиция</span></div>
    {pending && <p><Info size={14} />{built ? "Выполняется цикл симуляции…" : "Сборка проекта…"}</p>}
    {error && <p role="alert"><CircleAlert size={14} />{error}</p>}
    {errors.map((item, i) => <button className="plc-message-error" key={i} onClick={() => onReveal(item)} title="Перейти к месту ошибки"><span><CircleAlert size={14} />{item.message}</span><span>{item.where ?? "Программа"}{item.line > 0 ? ` · строка ${item.line}` : ""}</span></button>)}
    {!pending && !error && !errors.length && <p><Info size={14} />{result?.ok ? "Сборка завершена. Ошибок: 0." : "Проект открыт. Нажмите «Пуск» (F5) или «Один цикл» (Ctrl+F5)."}</p>}
    {result?.runtime_error && <p>Выполнение остановлено. Завершённых циклов: {result.rows?.length ?? 0}.</p>}
    <div className="plc-message-footer">{errors.length} ошибок · 0 предупреждений <span><ChevronDown size={12} /> Сообщения проекта</span></div>
  </div>;
}
