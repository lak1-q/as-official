import { Plus } from "lucide-react";
import { useState, type KeyboardEvent } from "react";
import { FB_INPUTS, variableSuggestions, type FbdFunctionBlock, type FbdModel, type FbdNode } from "@/lib/plc";
import { MiniButton, MiniInput, MiniSelect, NameInput, RemoveButton, Suggestions } from "./controls";
import { GraphicalDeclarationsEditor } from "./graphical-declarations-editor";
import { declareFbdElements, fbdInstances } from "./graphical-declarations";
import { GraphicalHistoryTools, graphicalHistoryKey, useGraphicalHistory } from "./use-graphical-history";

import { FbdDiagram } from "./fbd-diagram";
export { FbdDiagram } from "./fbd-diagram";
import { FBD_OPS as OPS, FBD_ARG_NAMES as ARG_NAMES, defaultFbdNode as defaultNode, changeFbdNode, fbdNodeAt, insertFbdBlock, replaceFbdBlock, removeFbdBlock, duplicateFbdNetwork, renameFbdTarget, type FbdSelection } from "./fbd-model";
import { FbdCustomBlockEditor } from "./fbd-custom-block-editor";
import { updateFbdDefinitions } from "./fbd-custom-blocks";
import { fbdDefinition, fbdInputNames, fbdOutputNames, fbdDefaultValue } from "./fbd-library";
import { FbdBlockAssistant, FbdVariableAssistant } from "./fbd-assistant";

const caption = (node: FbdNode) => node.kind === "var" ? node.name : node.kind === "const" ? node.value : node.kind === "ref" ? node.network : node.kind === "op" ? node.op : node.instance;

function NodeEditor({ node, blocks, onChange, onSelectChild }: { node: FbdNode; blocks: FbdFunctionBlock[]; onChange: (n: FbdNode) => void; onSelectChild: (key: number | string) => void }) {
  return (
    <div className="grid gap-1.5 border-l-2 border-primary/30 pl-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <MiniSelect aria-label="Вид входа" value={node.kind} onChange={(e) => { const kind = e.target.value as FbdNode["kind"]; onChange((kind === "op" || kind === "fb") && (node.kind === "op" || node.kind === "fb") ? replaceFbdBlock(node, kind === "op" ? "AND" : "TON", blocks) : defaultNode(kind)); }}>
          <option value="var">переменная</option>
          <option value="const">константа</option>
          <option value="op">блок</option>
          <option value="fb">ФБ</option>
          <option value="ref">выход сети</option>
        </MiniSelect>
        {node.kind === "var" && (
          <NameInput className="w-28" list="fbd-names" aria-label="Переменная" value={node.name} onCommit={(name) => onChange({ ...node, name })} />
        )}
        {node.kind === "ref" && (
          <NameInput className="w-28" list="fbd-names" aria-label="Связанная сеть" value={node.network} onCommit={(network) => onChange({ ...node, network })} />
        )}
        {node.kind === "const" && (
          <MiniInput className="w-24" aria-label="Константа" value={node.value} onChange={(e) => onChange({ ...node, value: e.target.value })} />
        )}
        {node.kind === "op" && (
          <MiniSelect
            aria-label="Блок"
            value={node.op}
            onChange={(e) => {
              onChange(replaceFbdBlock(node, e.target.value, blocks));
            }}
          >
            {Object.keys(OPS).map((op) => (
              <option key={op}>{op}</option>
            ))}
          </MiniSelect>
        )}
        {node.kind === "fb" && (
          <>
            <MiniSelect
              aria-label="Тип блока"
              value={node.type}
              onChange={(e) => {
                onChange(replaceFbdBlock(node, e.target.value, blocks));
              }}
            >
              {[...Object.keys(FB_INPUTS), ...blocks.map((block) => block.name)].map((t) => (
                <option key={t}>{t}</option>
              ))}
            </MiniSelect>
            <NameInput className="w-20" aria-label="Имя экземпляра" value={node.instance} onCommit={(instance) => onChange({ ...node, instance })} />
            <span className="text-xs text-muted-foreground">выход</span>
            <MiniSelect aria-label="Выход блока" value={node.output} onChange={(e) => onChange({ ...node, output: e.target.value })}>
              {fbdOutputNames(node.type, blocks).map((o) => (
                <option key={o}>{o}</option>
              ))}
            </MiniSelect>
          </>
        )}
      </div>
      {node.kind === "op" &&
        node.args.map((arg, i) => (
          <div key={i} className="flex items-start gap-1">
            <div className="flex-1">
              <button type="button" className="rounded border px-2 py-1 font-mono text-xs hover:bg-accent" onClick={() => onSelectChild(i)}>{ARG_NAMES[node.op]?.[i] ?? `IN${i + 1}`} → {caption(arg)}</button>
            </div>
            {OPS[node.op] < 0 && node.args.length > 2 && (
              <RemoveButton label="Удалить вход" onClick={() => onChange({ ...node, args: node.args.filter((_, j) => j !== i) })} />
            )}
          </div>
        ))}
      {node.kind === "op" && OPS[node.op] < 0 && (
        <MiniButton className="justify-self-start" onClick={() => onChange({ ...node, args: [...node.args, defaultNode("var")] })}>
          <Plus aria-hidden /> вход
        </MiniButton>
      )}
      {node.kind === "fb" &&
        fbdInputNames(node.type, blocks).map((pin) =>
          node.inputs[pin] ? (
            <div key={pin} className="flex items-start gap-1">
              <div className="flex-1">
                <button type="button" className="rounded border px-2 py-1 font-mono text-xs hover:bg-accent" onClick={() => onSelectChild(pin)}>{pin} → {caption(node.inputs[pin])}</button>
              </div>
              <RemoveButton
                label={`Убрать вход ${pin}`}
                onClick={() => onChange({ ...node, inputs: Object.fromEntries(Object.entries(node.inputs).filter(([k]) => k !== pin)) })}
              />
            </div>
          ) : (
            <MiniButton key={pin} className="justify-self-start" onClick={() => {
              const port = fbdDefinition(node.type, blocks)?.inputs.find((item) => item.name === pin);
              const added: FbdNode = port && !port.defaultExpression ? { kind: "const", value: fbdDefaultValue(port) } : pin === "PT" && !port ? { kind: "const", value: "T#1s" } : defaultNode("var");
              onChange({ ...node, inputs: { ...node.inputs, [pin]: added } });
            }}>
              <Plus aria-hidden /> {pin}
            </MiniButton>
          ),
        )}
    </div>
  );
}

// ================================================================ редактор программы

export function FbdEditor({ value, onChange, showVariables = true }: { value: FbdModel; onChange: (model: FbdModel) => void; showVariables?: boolean }) {
  const history = useGraphicalHistory(value, onChange, declareFbdElements);
  const blocks = value.functionBlocks ?? [];
  const [customEditing, setCustomEditing] = useState<string | null>();
  const [selection, setSelection] = useState<FbdSelection>({ network: 0, path: [], kind: "node" });
  const [editing, setEditing] = useState<FbdSelection>();
  const [library, setLibrary] = useState<{ mode: "insert" | "replace"; position: FbdSelection }>();
  const [variables, setVariables] = useState<{ mode: "variable" | "instance" | "ref"; position: FbdSelection; type?: string }>();
  const [menu, setMenu] = useState<{ x: number; y: number; position: FbdSelection }>();
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [message, setMessage] = useState("");
  const active = Math.max(0, Math.min(selection.network, value.networks.length - 1));
  const network = value.networks[active];
  const position: FbdSelection = { ...selection, network: active, path: network && fbdNodeAt(network.expr, selection.path) ? selection.path : [] };
  const node = network && fbdNodeAt(network.expr, position.path);
  const instances = value.networks.flatMap((item) => fbdInstances(item.expr));
  const names = variableSuggestions(value.variables, instances);
  const perform = (next: FbdModel, selected = position) => {
    history.commit(next); setSelection(selected); setEditing(undefined); setMenu(undefined); setMessage("");
  };
  const select = (next: FbdSelection) => { setSelection(next); setMenu(undefined); };
  const setNode = (next: FbdNode, at = position) => {
    perform({ ...value, networks: value.networks.map((item, index) => index === at.network ? { ...item, expr: changeFbdNode(item.expr, at.path, () => next) } : item) }, at);
  };
  const insertNetwork = (index: number) => {
    perform({ ...value, networks: [...value.networks.slice(0, index), { target: "", expr: defaultNode("op") }, ...value.networks.slice(index)] }, { network: index, path: [], kind: "node" });
  };
  const moveNetwork = (delta: number) => {
    const index = active + delta;
    if (!network || index < 0 || index >= value.networks.length) return;
    const networks = [...value.networks]; [networks[index], networks[active]] = [networks[active], networks[index]];
    perform({ ...value, networks }, { ...position, network: index });
  };
  const removeNetwork = (index: number) => perform({ ...value, networks: value.networks.filter((_, current) => current !== index) }, { network: Math.max(0, index - 1), path: [], kind: "node" });
  const duplicate = () => { if (network) perform(duplicateFbdNetwork(value, active), { network: active + 1, path: [], kind: "node" }); };
  const applyBlock = (type: string, at: FbdSelection, mode: "insert" | "replace") => {
    const current = value.networks[at.network];
    if (!current) return;
    const expr = mode === "insert" ? insertFbdBlock(current.expr, at.path, type, blocks) : changeFbdNode(current.expr, at.path, (item) => replaceFbdBlock(item, type, blocks));
    perform({ ...value, networks: value.networks.map((item, index) => index === at.network ? { ...item, expr } : item) }, { ...at, kind: "node" });
    setLibrary(undefined);
  };
  const edit = (at: FbdSelection) => {
    const current = value.networks[at.network] && fbdNodeAt(value.networks[at.network].expr, at.path);
    setSelection(at); setMenu(undefined);
    if (at.kind === "input" || at.kind === "wire") { setLibrary({ mode: "insert", position: at }); return; }
    if (at.kind === "output" && current?.kind !== "fb") { setLibrary({ mode: "insert", position: at }); return; }
    setEditing(at);
  };
  const commitText = (at: FbdSelection, text: string) => {
    const current = value.networks[at.network] && fbdNodeAt(value.networks[at.network].expr, at.path);
    if (at.kind === "target") { perform(renameFbdTarget(value, at.network, text), at); return; }
    if (!current) return;
    if (at.kind === "instance" && current.kind === "fb") setNode({ ...current, instance: text }, at);
    else if (at.kind === "output" && current.kind === "fb") {
      if (!fbdOutputNames(current.type, blocks).some((pin) => pin.toLowerCase() === text.toLowerCase())) { setMessage(`У ${current.type} нет выхода ${text}`); return; }
      setNode({ ...current, output: fbdOutputNames(current.type, blocks).find((pin) => pin.toLowerCase() === text.toLowerCase())! }, at);
    } else if (current.kind === "var") setNode({ ...current, name: text }, at);
    else if (current.kind === "const") setNode({ ...current, value: text }, at);
    else if (current.kind === "ref") setNode({ ...current, network: text }, at);
    else if (text.toUpperCase() in OPS || text.toUpperCase() in FB_INPUTS || !!fbdDefinition(text, blocks)) applyBlock(text.toUpperCase(), at, "replace");
    else setMessage(`Неизвестный блок ${text}. Нажмите F2 для выбора из библиотеки.`);
  };
  const assistant = () => {
    if (!node || !network) return;
    if (position.kind === "wire" || position.kind === "input") { setLibrary({ mode: "insert", position }); return; }
    if (position.kind === "instance" && node.kind === "fb") { setVariables({ mode: "instance", position, type: node.type }); return; }
    if (position.kind === "target" || node.kind === "var" || node.kind === "ref") {
      const name = position.kind === "target" ? network.target : node.kind === "var" ? node.name : "";
      const type = value.variables.find((item) => item.name.toLowerCase() === name.toLowerCase())?.type;
      setVariables({ mode: node.kind === "ref" && position.kind !== "target" ? "ref" : "variable", position, type }); return;
    }
    setLibrary({ mode: "replace", position });
  };
  const parent = network && position.path.length ? fbdNodeAt(network.expr, position.path.slice(0, -1)) : undefined;
  const inputOwner = position.kind === "input" && parent?.kind === "op" ? parent : node;
  const canAddInput = inputOwner?.kind === "op" && OPS[inputOwner.op] < 0;
  const addInput = () => {
    if (!network || !canAddInput || inputOwner?.kind !== "op") return;
    const args = [...inputOwner.args];
    const index = position.kind === "input" ? Number(position.path.at(-1)) : args.length;
    args.splice(index, 0, defaultNode("var"));
    const path = position.kind === "input" ? position.path.slice(0, -1) : position.path;
    setNode({ ...inputOwner, args }, { ...position, path, kind: "node" });
  };
  const removeBlock = () => {
    if (!network || !node || !["op", "fb"].includes(node.kind)) return;
    const expr = removeFbdBlock(network.expr, position.path);
    perform({ ...value, networks: value.networks.map((item, index) => index === active ? { ...item, expr } : item) });
  };
  const undo = () => { history.undo(); setEditing(undefined); setMenu(undefined); setMessage(""); };
  const redo = () => { history.redo(); setEditing(undefined); setMenu(undefined); setMessage(""); };
  const menuNode = menu && value.networks[menu.position.network] && fbdNodeAt(value.networks[menu.position.network].expr, menu.position.path);
  const keydown = (event: KeyboardEvent<HTMLDivElement>) => {
    graphicalHistoryKey(event, { undo, redo });
    if ((event.target as Element).closest('input, select, textarea, [contenteditable="true"]')) return;
    const ctrl = event.ctrlKey || event.metaKey;
    if (event.key === "F2") { event.preventDefault(); assistant(); }
    if (ctrl && event.key.toLowerCase() === "b" && network) { event.preventDefault(); setLibrary({ mode: "insert", position }); }
    if (ctrl && event.key.toLowerCase() === "u") { event.preventDefault(); addInput(); }
    if (event.shiftKey && event.key.toLowerCase() === "t") { event.preventDefault(); insertNetwork(value.networks.length ? active + 1 : 0); }
    if (event.key === "Delete") { event.preventDefault(); removeBlock(); }
    if (event.key === "F10" && (ctrl || event.shiftKey)) {
      event.preventDefault(); const rect = event.currentTarget.getBoundingClientRect(); setMenu({ position, x: rect.left + 20, y: rect.top + 30 });
    }
    if (event.key === "Escape") { setEditing(undefined); setMenu(undefined); }
  };

  return <div className="grid min-w-0 gap-3" data-testid="fbd-editor" onKeyDown={keydown}
    onPointerDown={(event) => { if (!(event.target as Element).closest('[role="menu"]')) setMenu(undefined); }}>
    {showVariables && <GraphicalDeclarationsEditor language="FBD" model={value} onChange={onChange} />}
    <Suggestions id="fbd-names" names={names} />
    <Suggestions id="fbd-networks" names={value.networks.map((item) => item.id ?? item.target)} />
    <Suggestions id="fbd-block-types" names={[...Object.keys(OPS), ...Object.keys(FB_INPUTS), ...blocks.map((block) => block.name)]} />
    <GraphicalHistoryTools history={{ ...history, undo, redo }} />
    <div role="toolbar" aria-label="Редактирование FBD" className="flex flex-wrap gap-1.5">
      <MiniButton onClick={() => setCustomEditing(null)}>Создать функциональный блок</MiniButton>
      <MiniButton disabled={!blocks.length} onClick={() => setCustomEditing(blocks[0].name)}>Мои блоки ({blocks.length})</MiniButton>
      <MiniButton data-add-network="" onClick={() => insertNetwork(value.networks.length ? active + 1 : 0)}><Plus />Сеть</MiniButton>
      <MiniButton disabled={!network} onClick={() => insertNetwork(active)}>Сеть перед</MiniButton>
      <MiniButton disabled={!network} onClick={() => setLibrary({ mode: "insert", position })}>Вставить блок</MiniButton>
      <MiniButton disabled={!node || !["op", "fb"].includes(node.kind)} onClick={() => setLibrary({ mode: "replace", position })}>Заменить блок</MiniButton>
      <MiniButton disabled={!network} onClick={assistant}>Помощник (F2)</MiniButton>
      <MiniButton disabled={!canAddInput} onClick={addInput}>Добавить вход</MiniButton>
      <MiniButton disabled={!network} onClick={duplicate}>Дублировать сеть</MiniButton>
      <MiniButton disabled={!network || active === 0} onClick={() => moveNetwork(-1)}>Сеть вверх</MiniButton>
      <MiniButton disabled={!network || active === value.networks.length - 1} onClick={() => moveNetwork(1)}>Сеть вниз</MiniButton>
    </div>
    <p className="text-xs text-muted-foreground">Выберите блок, порт или провод · двойной щелчок — подпись · Ctrl+B — вставить блок · F2 — помощник</p>
    {message && <p role="alert" className="text-sm text-destructive">{message}</p>}
    {value.networks.map((item, index) => {
      const key = item.id ?? `${item.target}:${index}`, folded = collapsed.has(key);
      return <section key={key} className={`grid min-w-0 gap-3 rounded-xl border p-3 ${active === index ? "border-primary/60" : ""}`} data-testid="fbd-network" data-selected={active === index}>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <button type="button" aria-label={`Выбрать сеть ${index + 1}`} aria-pressed={active === index} className="font-semibold" onClick={() => select({ network: index, path: [], kind: "node" })}>Сеть {index + 1}</button>
          <NameInput className="w-32" list="fbd-names" aria-label="Выход сети" value={item.target} onCommit={(target) => perform(renameFbdTarget(value, index, target), { network: index, path: [], kind: "target" })} />
          <button type="button" aria-label={`${folded ? "Развернуть" : "Свернуть"} сеть ${index + 1}`} aria-expanded={!folded} className="ml-auto text-xs text-muted-foreground" onClick={() => setCollapsed((items) => { const next = new Set(items); if (next.has(key)) next.delete(key); else next.add(key); return next; })}>{folded ? "Развернуть" : "Свернуть"}</button>
          <RemoveButton label={`Удалить сеть ${index + 1}`} onClick={() => removeNetwork(index)} />
        </div>
        {item.comment && <p className="whitespace-pre-wrap text-xs text-muted-foreground">{item.comment}</p>}
        {!folded && <FbdDiagram target={item.target} expr={item.expr} selected={active === index ? position : undefined}
          editing={editing?.network === index ? editing : undefined}
          onSelect={(next) => select({ network: index, ...next })} onEdit={(next) => edit({ network: index, ...next })}
          onCommit={(next, text) => commitText({ network: index, ...next }, text)} onCancel={() => setEditing(undefined)}
          onContextMenu={(next, x, y) => setMenu({ position: { network: index, ...next }, x, y })} />}
        {active === index && node && <section className="grid gap-2 rounded border bg-muted/20 p-2" aria-label="Свойства выбранного элемента FBD" data-testid="fbd-properties">
          <div className="plc-pane-title">Сеть {index + 1} · {position.kind === "target" ? "Результат" : position.kind === "input" || position.kind === "wire" ? "Соединение" : "Выбранный элемент"}</div>
          {position.kind === "target" ? <NameInput aria-label="Переменная результата" value={item.target} onCommit={(target) => commitText(position, target)} />
            : <NodeEditor blocks={blocks} key={`${index}:${JSON.stringify(position.path)}`} node={node} onChange={(next) => setNode(next)} onSelectChild={(child) => select({ network: index, path: [...position.path, child], kind: "node" })} />}
          {node.kind === "fb" && fbdDefinition(node.type, blocks) && <MiniButton onClick={() => setCustomEditing(node.type)}>Редактировать реализацию блока</MiniButton>}
          <label className="grid gap-1 text-xs">Комментарий сети<textarea key={item.comment ?? ""} aria-label="Комментарий сети FBD" rows={2} maxLength={2000} className="w-full rounded border bg-background p-2 text-sm" defaultValue={item.comment ?? ""} onBlur={(event) => { if (event.currentTarget.value !== (item.comment ?? "")) perform({ ...value, networks: value.networks.map((current, number) => number === index ? { ...current, comment: event.currentTarget.value } : current) }); }} /></label>
        </section>}
      </section>;
    })}
    {!value.networks.length && <p className="p-4 text-sm text-muted-foreground">Добавьте сеть, затем выберите соединение для вставки блоков.</p>}
    {customEditing !== undefined && <FbdCustomBlockEditor blocks={blocks} initialName={customEditing ?? undefined} onClose={() => setCustomEditing(undefined)} onSave={(definitions, previous, next) => perform(updateFbdDefinitions(value, definitions, previous, next))} />}
    {library && <FbdBlockAssistant blocks={blocks} mode={library.mode} onClose={() => setLibrary(undefined)} onSelect={(type) => applyBlock(type, library.position, library.mode)} />}
    {variables && <FbdVariableAssistant model={value} expectedType={variables.type} mode={variables.mode} onClose={() => setVariables(undefined)} onSelect={(name) => { commitText(variables.position, name); setVariables(undefined); }} />}
    {menu && <div role="menu" aria-label="Действия FBD" className="fixed z-50 grid min-w-52 rounded border bg-popover p-1 text-xs shadow-lg" style={{ left: Math.max(4, Math.min(menu.x, innerWidth - 230)), top: Math.max(4, Math.min(menu.y, innerHeight - 290)) }}>
      <button type="button" role="menuitem" className="rounded p-2 text-left hover:bg-accent" onClick={() => { setLibrary({ mode: "insert", position: menu.position }); setMenu(undefined); }}>Вставить блок в соединение</button>
      <button type="button" role="menuitem" className="rounded p-2 text-left hover:bg-accent" onClick={() => edit(menu.position)}>Изменить элемент</button>
      <button type="button" role="menuitem" disabled={!menuNode || !["op", "fb"].includes(menuNode.kind)} className="rounded p-2 text-left hover:bg-accent disabled:opacity-40" onClick={() => { setLibrary({ mode: "replace", position: menu.position }); setMenu(undefined); }}>Заменить блок</button>
      <button type="button" role="menuitem" disabled={!menuNode || !["op", "fb"].includes(menuNode.kind)} className="rounded p-2 text-left hover:bg-accent disabled:opacity-40" onClick={removeBlock}>Убрать блок, сохранив первый вход</button>
      <button type="button" role="menuitem" className="rounded border-t p-2 text-left hover:bg-accent" onClick={() => insertNetwork(menu.position.network)}>Сеть перед выбранной</button>
      <button type="button" role="menuitem" className="rounded p-2 text-left hover:bg-accent" onClick={() => insertNetwork(menu.position.network + 1)}>Сеть после выбранной</button>
      <button type="button" role="menuitem" className="rounded p-2 text-left hover:bg-accent" onClick={duplicate}>Дублировать сеть</button>
      <button type="button" role="menuitem" className="rounded p-2 text-left text-muted-foreground" onClick={() => setMenu(undefined)}>Закрыть</button>
    </div>}
  </div>;
}
