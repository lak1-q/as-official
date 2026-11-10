import { Copy, GitBranch, Plus, Redo2, Trash2, Undo2, X } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import type { LdCoil, LdCoilKind, LdContact, LdModel, LdRung } from "@/lib/plc";
import { variableSuggestions } from "@/lib/plc";
import { MiniInput, MiniSelect, Suggestions } from "./controls";
import { LdCanvas, LdSymbol } from "./ld-canvas";
import { layoutLd } from "./ld-layout";
import { CONTACT_TYPES, COIL_TYPES, LD_BLOCKS, canDrop, insertContact, insertParallel, moveContact, outputsOf, pinValue, removeTarget, selectedElement, setOutputs, type LdTarget } from "./ld-model";
import { VariablesEditor } from "./variables-editor";

function Tool({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return <button type="button" aria-label={label} title={label} disabled={disabled} onClick={onClick}
    className="inline-flex h-8 min-w-8 shrink-0 items-center justify-center gap-1 rounded-md px-2 text-xs text-foreground hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-35 [&_svg]:size-4">{children}</button>;
}

export function LdEditor({ value, onChange, showVariables = true }: { value: LdModel; onChange: (model: LdModel) => void; showVariables?: boolean }) {
  const [selected, setSelected] = useState<LdTarget>({ rung: 0, kind: "network" });
  const [editing, setEditing] = useState<LdTarget>();
  const [zoom, setZoom] = useState(1);
  const [past, setPast] = useState<LdRung[][]>([]), [future, setFuture] = useState<LdRung[][]>([]);
  const [context, setContext] = useState<{ x: number; y: number }>();
  const id = useId();
  const active: LdTarget = value.rungs[selected.rung] ? selected : { rung: 0, kind: "network" };
  const rung = value.rungs[active.rung], element = selectedElement(value, active);
  const coil = active.kind === "coil" ? element as LdCoil | undefined : undefined;
  const definition = coil ? LD_BLOCKS[coil.kind] : undefined;
  const instances = value.rungs.flatMap(outputsOf).filter((output) => LD_BLOCKS[output.kind]).map((output) => ({ name: output.var, type: LD_BLOCKS[output.kind]!.name }));
  const names = variableSuggestions(value.variables, instances);
  const commit = (edit: (rungs: LdRung[]) => LdTarget | undefined) => {
    const rungs = structuredClone(value.rungs), target = edit(rungs);
    setPast((history) => [...history.slice(-59), value.rungs]); setFuture([]);
    onChange({ ...value, rungs });
    setSelected(target ?? { rung: Math.max(0, Math.min(active.rung, rungs.length - 1)), kind: "network" });
    setEditing(undefined); setContext(undefined);
    return target;
  };
  const select = (target: LdTarget) => { setSelected(target); setEditing(undefined); setContext(undefined); };
  const undo = () => {
    if (!past.length) return;
    onChange({ ...value, rungs: past[past.length - 1] }); setFuture((history) => [value.rungs, ...history]); setPast(past.slice(0, -1)); setEditing(undefined); setSelected({ rung: 0, kind: "network" });
  };
  const redo = () => {
    if (!future.length) return;
    onChange({ ...value, rungs: future[0] }); setPast((history) => [...history, value.rungs]); setFuture(future.slice(1)); setEditing(undefined); setSelected({ rung: 0, kind: "network" });
  };
  const addNetwork = () => commit((rungs) => {
    const index = Math.min(active.rung + 1, rungs.length);
    rungs.splice(index, 0, { blocks: [], coil: { kind: "out", var: "" } });
    return { rung: index, kind: "coil", index: 0 };
  });
  const addContact = (kind: LdContact["kind"]) => {
    if (!rung) { addNetwork(); return; }
    const target = commit((rungs) => insertContact(rungs, active, kind));
    setEditing(target);
  };
  const parallel = () => {
    if (!rung) return;
    const target = commit((rungs) => insertParallel(rungs, active));
    setEditing(target);
  };
  const instanceName = (kind: LdCoilKind) => {
    const prefix = ["ton", "tof", "tp"].includes(kind) ? "T" : ["ctu", "ctd", "ctud"].includes(kind) ? "C" : ["sr", "rs"].includes(kind) ? "Latch" : "Edge";
    const used = new Set([...value.variables.map((variable) => variable.name.toLowerCase()), ...value.rungs.flatMap(outputsOf).map((output) => output.var.toLowerCase())]);
    let number = 1;
    while (used.has(`${prefix}${number}`.toLowerCase())) number++;
    return `${prefix}${number}`;
  };
  const addOutput = (kind: LdCoilKind) => {
    if (!rung) { addNetwork(); return; }
    const target = commit((rungs) => {
      const outputs = outputsOf(rungs[active.rung]);
      const output: LdCoil = { kind, var: LD_BLOCKS[kind] ? instanceName(kind) : "" };
      const index = outputs.length === 1 && !outputs[0].var ? 0 : active.kind === "coil" ? active.index : outputs.length;
      if (outputs.length === 1 && !outputs[0].var) outputs[0] = output;
      else outputs.splice(index, 0, output);
      setOutputs(rungs[active.rung], outputs);
      return { rung: active.rung, kind: "coil", index };
    });
    if (!LD_BLOCKS[kind]) setEditing(target);
  };
  const remove = () => { if (rung && active.kind !== "wire") commit((rungs) => { removeTarget(rungs, active); return undefined; }); };
  const duplicate = () => { if (rung) commit((rungs) => { rungs.splice(active.rung + 1, 0, structuredClone(rung)); return { rung: active.rung + 1, kind: "network" }; }); };
  const updateElement = (target: LdTarget, patch: { var?: string; kind?: LdContact["kind"] | LdCoilKind; inputs?: Record<string, string> }) => commit((rungs) => {
    const current = selectedElement({ ...value, rungs }, target);
    if (current) Object.assign(current, patch);
    return target;
  });
  const rename = (target: LdTarget, name: string) => updateElement(target, { var: name });
  const move = (from: LdTarget, to: LdTarget) => {
    if (!canDrop(value, from, to)) return;
    commit((rungs) => {
      if (from.kind === "contact") return moveContact(rungs, from, to);
      if (from.kind === "network") {
        const [network] = rungs.splice(from.rung, 1);
        rungs.splice(to.rung, 0, network);
        return { rung: to.rung, kind: "network" };
      }
      if (from.kind === "coil") {
        const source = outputsOf(rungs[from.rung]), item = source.splice(from.index, 1)[0];
        if (from.rung === to.rung) {
          const index = to.kind === "coil" ? to.index - (from.index < to.index ? 1 : 0) : source.length;
          source.splice(index, 0, item); setOutputs(rungs[from.rung], source);
          return { rung: to.rung, kind: "coil", index };
        }
        setOutputs(rungs[from.rung], source);
        const destination = outputsOf(rungs[to.rung]);
        if (destination.length === 1 && !destination[0].var && destination[0].kind === "out") {
          setOutputs(rungs[to.rung], [item]); return { rung: to.rung, kind: "coil", index: 0 };
        }
        const index = to.kind === "coil" ? to.index : destination.length;
        destination.splice(index, 0, item); setOutputs(rungs[to.rung], destination);
        return { rung: to.rung, kind: "coil", index };
      }
    });
  };
  const isNewVariable = element && !definition && /^[A-Za-z_]\w*$/.test(element.var) && !["TRUE", "FALSE"].includes(element.var.toUpperCase()) && !value.variables.some((variable) => variable.name.toLowerCase() === element.var.toLowerCase());

  return <div className="grid min-w-0 gap-3" data-testid="ld-editor" onPointerDown={(event) => { if (!(event.target as Element).closest('[role="menu"]')) setContext(undefined); }}
    onKeyDown={(event) => {
      if ((event.target as Element).closest("input, select, textarea")) return;
      const ctrl = event.ctrlKey || event.metaKey;
      const canvasTarget = !!(event.target as Element).closest("[data-ld-target]");
      if (ctrl && ["o", "r", "l", "b", "z", "y"].includes(event.key.toLowerCase())) {
        event.preventDefault(); event.stopPropagation();
        const key = event.key.toLowerCase();
        if (key === "o") addContact("no"); if (key === "r") parallel(); if (key === "l") addOutput("out"); if (key === "b") addOutput("ton");
        if (key === "z") { if (event.shiftKey) redo(); else undo(); } if (key === "y") redo();
      }
      if (event.key === "Delete") { event.preventDefault(); remove(); }
      if (!ctrl && event.shiftKey && event.key.toLowerCase() === "t") { event.preventDefault(); addNetwork(); }
      if ((event.key === "Enter" && canvasTarget || event.key === "F2") && element) { event.preventDefault(); setEditing(active); }
      if (event.key === "Escape") { setEditing(undefined); setContext(undefined); }
      if (canvasTarget && (event.key === "ArrowUp" || event.key === "ArrowDown")) { event.preventDefault(); select({ rung: Math.max(0, Math.min(value.rungs.length - 1, active.rung + (event.key === "ArrowUp" ? -1 : 1))), kind: "network" }); }
      if (canvasTarget && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
        event.preventDefault();
        const targets = layoutLd(value).networks[active.rung]?.positions.map((position) => position.target) ?? [];
        const current = targets.findIndex((target) => JSON.stringify(target) === JSON.stringify(active));
        const next = targets[Math.max(0, Math.min(targets.length - 1, current + (event.key === "ArrowRight" ? 1 : -1)))];
        if (next) select(next);
      }
      if (event.key === "F10" && (ctrl || event.shiftKey)) {
        event.preventDefault();
        const bounds = event.currentTarget.getBoundingClientRect();
        setContext({ x: Math.min(bounds.left + 24, innerWidth - 225), y: Math.min(bounds.top + 60, innerHeight - 300) });
      }
    }}>
    {showVariables && <VariablesEditor value={value.variables} onChange={(variables) => onChange({ ...value, variables })} />}
    <Suggestions id="ld-names" names={names} />
    <div className="overflow-hidden rounded-lg border bg-card">
      <div className="flex flex-wrap items-center gap-1 border-b bg-muted/30 p-1.5" role="toolbar" aria-label="Редактирование LD">
        <Tool label="Добавить сеть (Shift+T)" onClick={addNetwork}><Plus /><span>Сеть</span></Tool>
        <span className="mx-1 h-5 border-l" />
        {(Object.keys(CONTACT_TYPES) as LdContact["kind"][]).map((kind) => <Tool key={kind} label={`Вставить контакт: ${CONTACT_TYPES[kind]}`} onClick={() => addContact(kind)} disabled={!rung}><LdSymbol kind={kind} /></Tool>)}
        <Tool label="Параллельная ветвь (Ctrl+R)" onClick={parallel} disabled={!rung}><GitBranch /></Tool>
        <Tool label="Добавить катушку (Ctrl+L)" onClick={() => addOutput("out")} disabled={!rung}><LdSymbol kind="out" /></Tool>
        <MiniSelect aria-label="Добавить функциональный блок" value="" className="max-w-32 text-xs" disabled={!rung} onChange={(event) => { if (event.target.value) addOutput(event.target.value as LdCoilKind); }}>
          <option value="">Блок…</option>{Object.entries(LD_BLOCKS).map(([key, block]) => <option key={key} value={key}>{block.name}</option>)}
        </MiniSelect>
        <span className="mx-1 h-5 border-l" /><Tool label="Удалить выбранное (Delete)" onClick={remove} disabled={!rung || active.kind === "wire"}><Trash2 /></Tool>
        <Tool label="Отменить (Ctrl+Z)" onClick={undo} disabled={!past.length}><Undo2 /></Tool><Tool label="Повторить (Ctrl+Y)" onClick={redo} disabled={!future.length}><Redo2 /></Tool>
        <MiniSelect aria-label="Масштаб LD" value={zoom} className="ml-auto text-xs" onChange={(event) => setZoom(Number(event.target.value))}>{[0.5, 0.75, 1, 1.25, 1.5, 2].map((scale) => <option key={scale} value={scale}>{scale * 100}%</option>)}</MiniSelect>
      </div>
      <LdCanvas model={value} selected={active} onSelect={select} editing={editing} onEdit={(target) => { setSelected(target); setEditing(target); }}
        onRename={rename} onCancelEdit={() => setEditing(undefined)} zoom={zoom} onMove={move}
        onContextMenu={(target, x, y) => { setSelected(target); setEditing(undefined); setContext({ x: Math.min(x, window.innerWidth - 225), y: Math.min(y, window.innerHeight - 300) }); }} />
      {!value.rungs.length && <p className="p-4 text-sm text-muted-foreground">Добавьте сеть, затем контакты и выходы.</p>}
      <div className="border-t bg-muted/20 px-3 py-1.5 text-xs text-muted-foreground">Выберите элемент · двойной щелчок — имя · перетаскивание — перемещение</div>
    </div>
    <section className="grid gap-3 rounded-lg border bg-muted/15 p-3" aria-label="Свойства выбранного элемента">
      <div className="flex items-center justify-between gap-2"><h4 className="text-xs font-semibold">Сеть {active.rung + 1} · {element ? definition?.name ?? (active.kind === "contact" ? "Контакт" : "Катушка") : active.kind === "wire" ? "Соединение" : "Свойства сети"}</h4><span className="text-xs text-muted-foreground">{value.rungs.length} сетей</span></div>
      {element && <div className="grid gap-3 sm:grid-cols-2">
        <label className="grid gap-1 text-xs" htmlFor={`${id}-name`}>{definition ? "Экземпляр блока" : "Переменная"}<MiniInput id={`${id}-name`} aria-label={definition ? "Имя экземпляра" : "Переменная элемента"} list="ld-names" value={element.var} onChange={(event) => rename(active, event.target.value)} placeholder="???" /></label>
        <label className="grid gap-1 text-xs" htmlFor={`${id}-kind`}>Тип элемента<MiniSelect id={`${id}-kind`} aria-label="Тип элемента" value={element.kind} onChange={(event) => {
          const kind = event.target.value as LdCoilKind | LdContact["kind"];
          const blockKind = kind as LdCoilKind;
          const nextVar = active.kind === "coil" && !!LD_BLOCKS[blockKind] !== !!definition ? LD_BLOCKS[blockKind] ? instanceName(blockKind) : "" : element.var;
          const pins = LD_BLOCKS[blockKind]?.inputs.slice(1).map((pin) => pin.toLowerCase()) ?? [];
          const inputs = Object.fromEntries(Object.entries(coil?.inputs ?? {}).filter(([pin]) => pins.includes(pin.toLowerCase())));
          updateElement(active, { kind, var: nextVar, ...(active.kind === "coil" ? { inputs } : {}) });
        }}>{Object.entries(active.kind === "contact" ? CONTACT_TYPES : COIL_TYPES).map(([kind, label]) => <option key={kind} value={kind}>{label}</option>)}</MiniSelect></label>
        {definition && coil && <><p className="self-center text-xs text-muted-foreground">{definition.inputs[0]} подключён к контактной цепи.</p>
          {definition.inputs.slice(1).map((pin) => <label key={pin} className="grid gap-1 text-xs" htmlFor={`${id}-${pin}`}>{pin}<MiniInput id={`${id}-${pin}`} aria-label={`Вход ${pin}`} value={pinValue(coil, pin)} list="ld-names" onChange={(event) => updateElement(active, { inputs: { ...coil.inputs, [pin.toLowerCase()]: event.target.value } })} /></label>)}
        </>}
      </div>}
      {isNewVariable && element && <button type="button" className="justify-self-start text-xs text-primary underline underline-offset-2" onClick={() => onChange({ ...value, variables: [...value.variables, { name: element.var, type: "BOOL" }] })}>Объявить {element.var} : BOOL</button>}
      {rung && <label className="grid gap-1 text-xs" htmlFor={`${id}-comment`}>Комментарий сети<MiniInput id={`${id}-comment`} value={rung.comment ?? ""} onChange={(event) => commit((rungs) => { rungs[active.rung].comment = event.target.value; return active; })} /></label>}
    </section>
    {context && <div role="menu" aria-label="Действия LD" className="fixed z-50 grid min-w-52 rounded-lg border bg-popover p-1 text-sm shadow-lg" style={{ left: Math.max(4, context.x), top: Math.max(4, context.y) }}>
      {[{ label: "Контакт перед выбранным", action: () => addContact("no"), icon: <LdSymbol kind="no" /> }, { label: "Параллельная ветвь", action: parallel, icon: <GitBranch size={15} /> }, { label: "Катушка параллельно", action: () => addOutput("out"), icon: <LdSymbol kind="out" /> }, { label: "Таймер TON", action: () => addOutput("ton"), icon: <LdSymbol kind="ton" /> }, { label: "Сеть после выбранной", action: addNetwork, icon: <Plus size={15} /> }, { label: "Дублировать сеть", action: duplicate, icon: <Copy size={15} /> }, { label: "Удалить выбранное", action: remove, icon: <Trash2 size={15} /> }].map((item) => <button key={item.label} role="menuitem" className="flex items-center gap-2 rounded px-2 py-1.5 text-left text-xs hover:bg-accent" onClick={item.action}>{item.icon}{item.label}</button>)}
      <button role="menuitem" className="flex items-center gap-2 border-t px-2 py-1.5 text-left text-xs text-muted-foreground" onClick={() => setContext(undefined)}><X size={14} />Закрыть</button>
    </div>}
  </div>;
}
