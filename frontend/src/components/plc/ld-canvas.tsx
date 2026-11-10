import { useRef, useState, type PointerEvent } from "react";
import type { LdCoil, LdCoilKind, LdContact, LdModel } from "@/lib/plc";
import { layoutLd, type LdPosition } from "./ld-layout";
import { CONTACT_TYPES, COIL_TYPES, LD_BLOCKS, canDrop, pinValue, type LdTarget } from "./ld-model";

export function LdSymbolShape({ kind }: { kind: LdContact["kind"] | LdCoilKind }) {
  if (["no", "nc", "p", "n"].includes(kind)) return <g fill="none" stroke="currentColor" strokeWidth={1.7}>
    <path d="M -9 -13 V 13 M 9 -13 V 13" />
    {kind === "nc" && <path d="M -14 15 L 14 -15" />}
    {(kind === "p" || kind === "n") && <text x={0} y={4} textAnchor="middle" fill="currentColor" stroke="none" fontSize={11} fontFamily="monospace">{kind.toUpperCase()}</text>}
  </g>;
  if (LD_BLOCKS[kind as LdCoilKind]) return <g><rect x={-18} y={-14} width={36} height={28} fill="var(--card)" stroke="currentColor" /><text x={0} y={3} fontSize={9} textAnchor="middle" fill="currentColor">{LD_BLOCKS[kind as LdCoilKind]!.name}</text></g>;
  return <g fill="none" stroke="currentColor" strokeWidth={1.7}>
    <path d="M -7 -14 Q -22 0 -7 14 M 7 -14 Q 22 0 7 14" />
    {kind === "neg" && <path d="M -11 16 L 11 -16" />}
    {(kind === "set" || kind === "reset") && <text x={0} y={4} textAnchor="middle" fill="currentColor" stroke="none" fontSize={12} fontFamily="monospace">{kind === "set" ? "S" : "R"}</text>}
  </g>;
}
export function LdSymbol({ kind }: { kind: LdContact["kind"] | LdCoilKind }) {
  return <svg width={28} height={22} style={{ width: 28, height: 22 }} viewBox="-25 -21 50 42" aria-hidden><path d="M -25 0 H -16 M 16 0 H 25" fill="none" stroke="currentColor" strokeWidth={1.5} /><LdSymbolShape kind={kind} /></svg>;
}

function FunctionBlock({ position, monitorValues }: { position: LdPosition; monitorValues?: Record<string, unknown> }) {
  const coil = position.element as LdCoil, definition = LD_BLOCKS[coil.kind]!;
  const left = position.x - 56, right = position.x + 56, top = position.y - 31;
  const height = Math.max(2, definition.inputs.length, definition.outputs.length) * 28 + 13;
  return <g data-testid={`ld-block-${definition.name}`}>
    <text x={position.x} y={top - 9} textAnchor="middle" className="fill-foreground font-mono text-[12px]">{coil.var || "???"}</text>
    <rect x={left} y={top} width={112} height={height} className="fill-card stroke-foreground" strokeWidth={1.5} />
    <text x={position.x} y={top + 15} textAnchor="middle" className="fill-foreground font-mono text-[12px] font-semibold">{definition.name}</text>
    <line x1={left} x2={right} y1={top + 21} y2={top + 21} className="stroke-border" />
    {definition.inputs.map((pin, index) => {
      const y = position.y + index * 28;
      return <g key={pin}><text x={left + 6} y={y + 4} className="fill-foreground font-mono text-[11px]">{pin}</text>
        {index > 0 && <><path d={`M ${left - 10} ${y} H ${left}`} className="stroke-foreground" /><text x={left - 14} y={y + 4} textAnchor="end" className="fill-muted-foreground font-mono text-[11px]">{pinValue(coil, pin)}</text></>}
      </g>;
    })}
    {definition.outputs.map((pin, index) => {
      const y = position.y + index * 28;
      const value = monitorValues?.[`${coil.var}.${pin}`.toLowerCase()];
      const display = value === true ? "TRUE" : value === false ? "FALSE" : value == null ? `${coil.var}.${pin}` : String(value);
      return <g key={pin}><text x={right - 6} y={y + 4} textAnchor="end" className="fill-foreground font-mono text-[11px]">{pin}</text>
        {(index > 0 || monitorValues) && <><path d={`M ${right} ${y} H ${right + 10}`} className="stroke-foreground" />{monitorValues && <rect x={right + 12} y={y - 8} width={Math.max(30, display.length * 6 + 5)} height={15} fill="var(--card)" />}<text x={right + 14} y={y + 4} className="fill-muted-foreground font-mono text-[10px]">{coil.var ? display : "???"}</text></>}
      </g>;
    })}
  </g>;
}

function InlineName({ position, onCommit, onCancel }: { position: LdPosition; onCommit: (name: string) => void; onCancel: () => void }) {
  const [name, setName] = useState(position.element.var);
  const cancelled = useRef(false);
  const isBlock = position.target.kind === "coil" && LD_BLOCKS[(position.element as LdCoil).kind];
  return <foreignObject x={position.x - 74} y={position.y - (isBlock ? 62 : 50)} width={148} height={30}>
    <input autoFocus onFocus={(event) => event.currentTarget.select()} aria-label="Имя элемента на схеме" list="ld-names" value={name} onChange={(event) => setName(event.target.value)}
      className="h-7 w-full rounded border border-primary bg-background px-1 font-mono text-xs text-foreground outline-none"
      onBlur={() => { if (!cancelled.current) onCommit(name.trim()); }}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Enter") { event.preventDefault(); cancelled.current = true; onCommit(name.trim()); }
        if (event.key === "Escape") { event.preventDefault(); cancelled.current = true; onCancel(); }
      }} />
  </foreignObject>;
}

export function LdCanvas({ model, selected, onSelect, editing, onEdit, onRename, onCancelEdit, onContextMenu, onMove, zoom, monitorValues }: {
  model: LdModel; selected: LdTarget; onSelect: (target: LdTarget) => void;
  editing?: LdTarget; onEdit: (target: LdTarget) => void; onRename: (target: LdTarget, name: string) => void; onCancelEdit: () => void;
  onContextMenu: (target: LdTarget, x: number, y: number) => void; onMove: (from: LdTarget, to: LdTarget) => void; zoom: number;
  monitorValues?: Record<string, unknown>;
}) {
  const layout = layoutLd(model);
  const drag = useRef<{ target: LdTarget; x: number; y: number; moving: boolean } | undefined>(undefined);
  const [dragging, setDragging] = useState(false), [dropKey, setDropKey] = useState("");
  const key = JSON.stringify(selected), editKey = JSON.stringify(editing);
  const editPosition = layout.networks.flatMap((network) => network.positions).find((position) => JSON.stringify(position.target) === editKey);
  const targetAt = (event: PointerEvent<SVGSVGElement>) => {
    const element = document.elementFromPoint?.(event.clientX, event.clientY)?.closest("[data-ld-target]");
    const data = element?.getAttribute("data-ld-target");
    return data && drag.current && canDrop(model, drag.current.target, JSON.parse(data)) ? data : undefined;
  };
  return <div className="max-h-[34rem] min-h-64 overflow-auto bg-background" data-testid="ld-canvas-scroll">
    <svg width={layout.width * zoom} height={layout.height * zoom} viewBox={`0 0 ${layout.width} ${layout.height}`} role="group" aria-label="Лестничная диаграмма LD"
      className={`block max-w-none select-none text-foreground ${dragging ? "cursor-grabbing" : ""}`} data-testid="ld-canvas"
      onPointerDown={(event) => {
        if (event.button !== 0 || (event.target as Element).closest("foreignObject")) return;
        const data = (event.target as Element).closest("[data-ld-target]")?.getAttribute("data-ld-target");
        if (data) { const target: LdTarget = JSON.parse(data); if (target.kind !== "wire") drag.current = { target, x: event.clientX, y: event.clientY, moving: false }; }
      }}
      onPointerMove={(event) => {
        if (!drag.current) return;
        if (Math.hypot(event.clientX - drag.current.x, event.clientY - drag.current.y) > 7) {
          event.currentTarget.setPointerCapture?.(event.pointerId);
          drag.current.moving = true; setDragging(true); setDropKey(targetAt(event) ?? "");
        }
      }}
      onPointerUp={(event) => {
        if (drag.current?.moving) {
          const target = targetAt(event);
          if (target) onMove(drag.current.target, JSON.parse(target));
        }
        drag.current = undefined; setDragging(false); setDropKey("");
        if (event.currentTarget.hasPointerCapture?.(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
      }}
      onPointerCancel={() => { drag.current = undefined; setDragging(false); setDropKey(""); }}>
      {layout.rails.map((x) => <line key={x} x1={x} x2={x} y1={16} y2={layout.height - 16} className="stroke-foreground" strokeWidth={2} />)}
      {layout.networks.map((network) => <g key={network.index} data-testid="ld-rung">
        <line x1={0} x2={layout.width} y1={network.top + network.height} y2={network.top + network.height} className="stroke-border" strokeDasharray="2 4" />
        <g role="button" tabIndex={0} aria-label={`Сеть ${network.index + 1}`} data-ld-target={JSON.stringify({ rung: network.index, kind: "network" })}
          onClick={() => onSelect({ rung: network.index, kind: "network" })}
          onContextMenu={(event) => { event.preventDefault(); onContextMenu({ rung: network.index, kind: "network" }, event.clientX, event.clientY); }}>
          <rect x={2} y={network.top + 2} width={40} height={25} rx={3} className={selected.rung === network.index ? "fill-primary/10" : "fill-transparent"} />
          <text x={22} y={network.top + 18} textAnchor="middle" className="fill-primary font-mono text-[11px]">{String(network.index + 1).padStart(4, "0")}</text>
        </g>
        <text x={64} y={network.top + 21} className="fill-muted-foreground font-mono text-[11px]">{model.rungs[network.index].comment ?? ""}</text>
        {network.wires.map((wire, index) => <line key={index} {...wire} className="stroke-foreground" strokeWidth={1.3} />)}
        {network.insertions.map((point, index) => {
          const target: LdTarget = { rung: network.index, kind: "wire", block: point.block }, id = JSON.stringify(target);
          return <g key={index} role="button" tabIndex={0} aria-label={`Соединение ${index + 1}, сеть ${network.index + 1}`} data-ld-target={id}
            onClick={() => onSelect(target)} onContextMenu={(event) => { event.preventDefault(); onContextMenu(target, event.clientX, event.clientY); }}>
            <rect x={point.x - 8} y={point.y - 12} width={16} height={24} className={key === id || dropKey === id ? "fill-primary/20 stroke-primary" : "fill-transparent hover:fill-muted"} />
          </g>;
        })}
        {network.positions.map((position) => {
          const target = position.target, id = JSON.stringify(target), element = position.element;
          const isBlock = target.kind === "coil" && !!LD_BLOCKS[(element as LdCoil).kind];
          const label = target.kind === "contact" ? `Контакт ${element.var || "???"}, ${CONTACT_TYPES[(element as LdContact).kind]}` : `${COIL_TYPES[(element as LdCoil).kind]} ${element.var || "???"}`;
          const monitoredValue = monitorValues?.[element.var.toLowerCase()];
          return <g key={id} role={monitorValues ? "group" : "button"} tabIndex={monitorValues ? undefined : 0} aria-label={label} aria-pressed={monitorValues ? undefined : key === id} data-ld-target={id}
            onClick={() => { if (!dragging) onSelect(target); }} onDoubleClick={() => onEdit(target)}
            onContextMenu={(event) => { event.preventDefault(); onContextMenu(target, event.clientX, event.clientY); }} className={monitorValues ? (monitoredValue === true ? "plc-monitored-true" : "") : "cursor-pointer"}>
            <title>{label}. Двойной щелчок — изменить имя; перетаскивание — переместить.</title>
            <rect x={position.x - position.width / 2 + 3} y={position.y - (isBlock ? 49 : 43)} width={position.width - 6} height={isBlock ? position.height + 3 : 67} rx={4}
              className={key === id || dropKey === id ? "fill-primary/8 stroke-primary" : "fill-transparent stroke-transparent hover:fill-muted/40"} strokeDasharray={dropKey === id ? "4 3" : undefined} />
            {isBlock ? <FunctionBlock position={position} monitorValues={monitorValues} /> : <>
              <text x={position.x} y={position.y - 23} textAnchor="middle" className="fill-foreground font-mono text-[12px]">{element.var || "???"}</text>
              <g transform={`translate(${position.x} ${position.y})`}><LdSymbolShape kind={element.kind} /></g>
            </>}
            {monitorValues && typeof monitoredValue === "boolean" && <text x={position.x} y={position.y + 29} textAnchor="middle" className="fill-muted-foreground font-mono text-[9px]">{monitoredValue ? "TRUE" : "FALSE"}</text>}
          </g>;
        })}
      </g>)}
      {editPosition && <InlineName key={editKey} position={editPosition} onCommit={(name) => onRename(editPosition.target, name)} onCancel={onCancelEdit} />}
    </svg>
  </div>;
}
