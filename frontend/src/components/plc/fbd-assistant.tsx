import { useState } from "react";
import { FB_INPUTS, type FbdFunctionBlock, type FbdModel } from "@/lib/plc";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FBD_OPS } from "./fbd-model";
import { fbdInputNames, fbdOutputNames, fbdPortType } from "./fbd-library";
import { fbdInstances } from "./graphical-declarations";

const DESCRIPTIONS: Record<string, string> = {
  AND: "Логическое И / побитовое И", OR: "Логическое ИЛИ / побитовое ИЛИ", XOR: "Исключающее ИЛИ", NOT: "Инверсия",
  ADD: "Сложение", SUB: "Вычитание", MUL: "Умножение", DIV: "Деление", MOD: "Остаток от деления",
  GT: "Больше", GE: "Больше или равно", LT: "Меньше", LE: "Меньше или равно", EQ: "Равно", NE: "Не равно",
  MIN: "Минимум", MAX: "Максимум", SEL: "Выбор из двух значений", LIMIT: "Ограничение диапазона", MOVE: "Передача значения", ABS: "Модуль числа",
  TON: "Задержка включения", TOF: "Задержка выключения", TP: "Импульс", CTU: "Счётчик вверх", CTD: "Счётчик вниз", CTUD: "Двунаправленный счётчик",
  R_TRIG: "Передний фронт", F_TRIG: "Задний фронт", SR: "Триггер с приоритетом установки", RS: "Триггер с приоритетом сброса",
};

export function FbdBlockAssistant({ mode, blocks = [], onSelect, onClose }: { mode: "insert" | "replace"; blocks?: FbdFunctionBlock[]; onSelect: (type: string) => void; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const names = [...Object.keys(FBD_OPS), ...Object.keys(FB_INPUTS), ...blocks.map((block) => block.name)].filter((name) => `${name} ${DESCRIPTIONS[name] ?? "Custom FUNCTION_BLOCK"}`.toLowerCase().includes(query.toLowerCase()));
  return <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}><DialogContent className="sm:max-w-lg"><DialogHeader>
    <DialogTitle>{mode === "insert" ? "Вставить блок в соединение" : "Заменить выбранный блок"}</DialogTitle>
    <DialogDescription>{mode === "insert" ? "Существующая ветвь подключится к первому входу нового блока." : "Существующие входы сохранятся по именам или позициям, насколько позволяет новый блок. Действие можно отменить."}</DialogDescription>
  </DialogHeader>
    <input autoFocus aria-label="Найти блок FBD" placeholder="Имя или назначение блока…" className="w-full rounded border bg-background px-3 py-2" value={query} onChange={(event) => setQuery(event.target.value)} />
    <div className="grid max-h-80 gap-1 overflow-auto" aria-label="Библиотека FBD">
      {names.map((name) => <button key={name} type="button" className="rounded border p-2 text-left hover:bg-accent" aria-label={`Выбрать блок ${name}`} disabled={mode === "insert" && !FBD_OPS[name] && !fbdInputNames(name, blocks).length} onClick={() => onSelect(name)}>
        <strong className="font-mono">{name}</strong><span className="ml-3 text-sm">{DESCRIPTIONS[name] ?? "FUNCTION_BLOCK"}</span>
        <small className="block text-muted-foreground">{fbdOutputNames(name, blocks).length ? `${fbdInputNames(name, blocks).join(", ")} → ${fbdOutputNames(name, blocks).join(", ")}` : `${Math.abs(FBD_OPS[name])}${FBD_OPS[name] < 0 ? "+" : ""} входа → результат`}</small>
        {mode === "insert" && !FBD_OPS[name] && !fbdInputNames(name, blocks).length && <small className="block text-muted-foreground">Блок без входов: выберите команду «Заменить блок».</small>}
      </button>)}
      {!names.length && <p className="p-3 text-sm text-muted-foreground">Блоки не найдены.</p>}
    </div>
  </DialogContent></Dialog>;
}

export function FbdVariableAssistant({ model, expectedType, mode, onSelect, onClose }: {
  model: FbdModel; expectedType?: string; mode: "variable" | "instance" | "ref";
  onSelect: (name: string) => void; onClose: () => void;
}) {
  const [query, setQuery] = useState(""), [compatible, setCompatible] = useState(true);
  const numeric = (type: string) => /^(S?INT|DINT|LINT|USINT|UINT|UDINT|ULINT|REAL|LREAL|BYTE|WORD|DWORD|LWORD)$/.test(type);
  const allVariables = [...new Map([...model.variables, ...model.networks.flatMap((net) => fbdInstances(net.expr))].map((item) => [item.name.toLowerCase(), item])).values()];
  const choices = mode === "ref" ? model.networks.map((net) => ({ name: net.id ?? net.target, type: model.variables.find((item) => item.name.toLowerCase() === net.target.toLowerCase())?.type ?? "", label: net.target }))
    : allVariables.filter((item) => mode !== "instance" || fbdOutputNames(item.type, model.functionBlocks).length).flatMap((item) => mode === "instance" || !fbdOutputNames(item.type, model.functionBlocks).length ? [{ ...item, label: item.name }]
      : fbdOutputNames(item.type, model.functionBlocks).map((pin) => ({ name: `${item.name}.${pin}`, label: `${item.name}.${pin}`, type: fbdPortType(item.type, pin, model.functionBlocks) })));
  const filtered = choices.filter((item) => item.label.toLowerCase().includes(query.toLowerCase()) && (!compatible || !expectedType || item.type === expectedType || mode !== "instance" && numeric(item.type) && numeric(expectedType)));
  return <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}><DialogContent className="sm:max-w-md"><DialogHeader>
    <DialogTitle>{mode === "ref" ? "Выходы сетей" : "Переменные FBD"}</DialogTitle><DialogDescription>Выберите имя для выбранной позиции схемы.</DialogDescription>
  </DialogHeader>
    <input autoFocus aria-label="Найти переменную FBD" className="w-full rounded border bg-background px-3 py-2" value={query} onChange={(event) => setQuery(event.target.value)} />
    {expectedType && <label className="flex gap-2 text-sm"><input type="checkbox" checked={compatible} onChange={(event) => setCompatible(event.target.checked)} />Совместимые с {expectedType}</label>}
    <div className="grid max-h-72 gap-1 overflow-auto">{filtered.map((item) => <button type="button" key={item.name} className="flex justify-between rounded border p-2 text-left hover:bg-accent" onClick={() => onSelect(item.name)}><span className="font-mono">{item.label}</span><small>{item.type}</small></button>)}
      {!filtered.length && <p className="text-sm text-muted-foreground">Подходящих переменных нет. Новое имя можно ввести непосредственно на схеме.</p>}
    </div>
  </DialogContent></Dialog>;
}
