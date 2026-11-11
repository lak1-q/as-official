import { useRef, type ReactNode } from "react";
import type { FbdNode } from "@/lib/plc";
import { FBD_ARG_NAMES, FBD_SYMBOLS, fbdChildren, type FbdPath, type FbdSelection } from "./fbd-model";

type Position = Pick<FbdSelection, "path" | "kind">;
type Props = {
  target: string; expr: FbdNode; selected?: Position; editing?: Position;
  onSelect?: (position: Position) => void; onEdit?: (position: Position) => void;
  onCommit?: (position: Position, value: string) => void; onCancel?: () => void;
  onContextMenu?: (position: Position, x: number, y: number) => void;
};
type Laid = { height: number; outY: number; parts: ReactNode[] };
const COL = 150, ROW = 38;
const same = (a: Position | undefined, b: Position) => a?.kind === b.kind && JSON.stringify(a.path) === JSON.stringify(b.path);
const textOf = (node: FbdNode) => node.kind === "var" ? node.name : node.kind === "const" ? node.value : node.kind === "ref" ? node.network : node.kind === "op" ? node.op : node.type;

function InlineText({ value, x, y, list, onCommit, onCancel }: { value: string; x: number; y: number; list?: string; onCommit: (value: string) => void; onCancel: () => void }) {
  const cancelled = useRef(false);
  return <foreignObject x={x - 85} y={y - 16} width={190} height={34}>
    <input autoFocus defaultValue={value} list={list} aria-label="Подпись элемента FBD"
      className="h-8 w-full rounded border border-primary bg-background px-2 font-mono text-xs text-foreground outline-none"
      onFocus={(event) => event.currentTarget.select()} onClick={(event) => event.stopPropagation()}
      onBlur={(event) => { if (!cancelled.current) onCommit(event.currentTarget.value.trim()); }}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Escape") { cancelled.current = true; onCancel(); }
        if (event.key === "Enter") { event.preventDefault(); cancelled.current = true; onCommit(event.currentTarget.value.trim()); }
      }} />
  </foreignObject>;
}

/** The same automatic tree layout serves the interactive editor and monitor. */
export function FbdDiagram(props: Props) {
  const interactive = !!props.onSelect;
  const edits: ReactNode[] = [];
  const control = (position: Position, label: string, children: ReactNode, edit?: { x: number; y: number; value: string; list?: string }) => {
    const active = same(props.selected, position);
    if (edit && same(props.editing, position)) edits.push(<InlineText key={`${position.kind}:${JSON.stringify(position.path)}`} {...edit}
      onCommit={(value) => props.onCommit?.(position, value)} onCancel={() => props.onCancel?.()} />);
    return <g key={`${position.kind}:${JSON.stringify(position.path)}`} role={interactive ? "button" : undefined} tabIndex={interactive ? 0 : undefined}
      aria-label={interactive ? label : undefined} aria-pressed={interactive ? active : undefined}
      data-fbd-kind={position.kind} data-fbd-path={JSON.stringify(position.path)}
      className={interactive ? "cursor-pointer outline-none focus:stroke-primary" : undefined}
      onFocus={interactive ? () => props.onSelect?.(position) : undefined}
      onClick={interactive ? (event) => { event.stopPropagation(); props.onSelect?.(position); } : undefined}
      onDoubleClick={interactive ? (event) => { event.stopPropagation(); props.onEdit?.(position); } : undefined}
      onKeyDown={interactive ? (event) => {
        if (event.key === "Enter") { event.preventDefault(); event.stopPropagation(); props.onEdit?.(position); }
      } : undefined}
      onContextMenu={interactive ? (event) => { event.preventDefault(); event.stopPropagation(); props.onSelect?.(position); props.onContextMenu?.(position, event.clientX, event.clientY); } : undefined}>
      <title>{label}</title>{children}
    </g>;
  };
  const depthOf = (node: FbdNode): number => 1 + Math.max(-1, ...fbdChildren(node).map(([, child]) => depthOf(child)));
  const maxDepth = depthOf(props.expr);
  const layout = (node: FbdNode, depth: number, top: number, path: FbdPath): Laid => {
    const right = (maxDepth - depth + 1) * COL;
    const nodePosition: Position = { path, kind: "node" };
    if (node.kind !== "op" && node.kind !== "fb") {
      const y = top + ROW / 2, value = textOf(node) || "?";
      const label = `${node.kind === "var" ? "Переменная" : node.kind === "const" ? "Константа" : "Ссылка на сеть"} ${value}`;
      return { height: ROW, outY: y, parts: [control(nodePosition, label, <>
        <rect x={right - COL + 4} y={y - 14} width={COL - 8} height={28} rx={3} fill={same(props.selected, nodePosition) ? "var(--accent)" : "transparent"} stroke={same(props.selected, nodePosition) ? "var(--primary)" : "none"} />
        <text x={right - 8} y={y + 4} textAnchor="end" className={`${node.kind === "const" ? "fill-primary" : "fill-foreground"} font-mono text-[12px]`}>{node.kind === "ref" ? "↗ " : ""}{value.length > 20 ? value.slice(0, 19) + "…" : value}</text>
      </>, { x: right - COL / 2, y, value: textOf(node), list: node.kind === "var" ? "fbd-names" : node.kind === "ref" ? "fbd-networks" : undefined })] };
    }
    const children = fbdChildren(node);
    const names = node.kind === "op" ? (FBD_ARG_NAMES[node.op] ?? children.map((_, index) => `IN${index + 1}`)) : Object.keys(node.inputs);
    let cursor = top + (node.kind === "fb" ? 25 : 0);
    const parts: ReactNode[] = [], ys: number[] = [];
    children.forEach(([key, child]) => {
      const laid = layout(child, depth + 1, cursor, [...path, key]);
      parts.push(...laid.parts); ys.push(laid.outY); cursor += laid.height;
    });
    const height = Math.max(cursor - top, 60), left = right - COL + 35, boxRight = right - 16;
    const boxTop = top + (node.kind === "fb" ? 25 : 3), bottom = top + height - 3;
    const outY = (boxTop + bottom) / 2;
    parts.push(control(nodePosition, `Блок ${node.kind === "op" ? node.op : node.type}`, <>
      <rect x={left} y={boxTop} width={boxRight - left} height={bottom - boxTop} rx={4} className={same(props.selected, nodePosition) ? "fill-accent stroke-primary" : "fill-card stroke-foreground"} strokeWidth={same(props.selected, nodePosition) ? 2.5 : 1.5} />
      <text x={(left + boxRight) / 2 + 8} y={outY + 4} textAnchor="middle" className="fill-foreground text-[12px] font-semibold">{node.kind === "op" ? FBD_SYMBOLS[node.op] ?? node.op : node.type}</text>
    </>, { x: (left + boxRight) / 2, y: outY, value: textOf(node), list: "fbd-block-types" }));
    children.forEach(([key], index) => {
      const childPath = [...path, key], y = ys[index], start = (maxDepth - depth) * COL - 6;
      const wire: Position = { path: childPath, kind: "wire" }, input: Position = { path: childPath, kind: "input" };
      parts.push(control(wire, `Соединение входа ${names[index]}`, <>
        <rect x={start} y={y - 8} width={left - start} height={16} fill="transparent" />
        <path d={`M ${start} ${y} H ${left}`} fill="none" stroke="transparent" strokeWidth={16} />
        <path d={`M ${start} ${y} H ${left}`} fill="none" stroke={same(props.selected, wire) ? "var(--primary)" : "var(--muted-foreground)"} strokeWidth={same(props.selected, wire) ? 3 : 1.5} />
      </>));
      parts.push(control(input, `Вход ${names[index]}`, <>
        <circle cx={left} cy={y} r={9} fill="transparent" />
        <circle cx={left} cy={y} r={3.5} fill={same(props.selected, input) ? "var(--primary)" : "var(--background)"} stroke="currentColor" />
        <text x={left + 6} y={y - 5} className="fill-muted-foreground text-[9px]">{names[index]}</text>
      </>));
    });
    const output: Position = { path, kind: "output" };
    parts.push(control(output, `Выход ${node.kind === "fb" ? node.output : node.op}`, <>
      <circle cx={boxRight} cy={outY} r={9} fill="transparent" />
      <circle cx={boxRight} cy={outY} r={3.5} fill={same(props.selected, output) ? "var(--primary)" : "var(--background)"} stroke="currentColor" />
      {node.kind === "fb" && <text x={boxRight - 5} y={outY - 8} textAnchor="end" className="fill-muted-foreground text-[9px]">{node.output}</text>}
    </>, node.kind === "fb" ? { x: boxRight - 25, y: outY, value: node.output } : undefined));
    if (node.kind === "fb") parts.push(control({ path, kind: "instance" }, `Экземпляр ${node.instance}`, <>
      <rect x={left} y={top} width={boxRight - left} height={22} fill={same(props.selected, { path, kind: "instance" }) ? "var(--accent)" : "transparent"} />
      <text x={(left + boxRight) / 2} y={top + 16} textAnchor="middle" className="fill-primary font-mono text-[11px]">{node.instance || "?"}</text>
    </>, { x: (left + boxRight) / 2, y: top + 12, value: node.instance, list: "fbd-names" }));
    return { height, outY, parts };
  };
  const laid = layout(props.expr, 0, 12, []);
  const right = (maxDepth + 1) * COL;
  const outputWire: Position = { path: [], kind: "wire" };
  const target: Position = { path: [], kind: "target" };
  return <div className="overflow-x-auto rounded-xl border bg-card p-2" data-testid="fbd-diagram">
    <svg viewBox={`-20 0 ${right + 240} ${laid.height + 55}`} width={right + 240} height={laid.height + 55}
      className="mx-auto block max-w-none text-foreground" role={interactive ? "group" : "img"} aria-label={`Сеть: ${props.target}`}
      onKeyDown={interactive ? (event) => {
        if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(event.key) || (event.target as Element).closest("foreignObject")) return;
        const controls = [...event.currentTarget.querySelectorAll<SVGGElement>('[role="button"]')];
        const index = controls.indexOf(document.activeElement as SVGGElement);
        const next = event.key === "Home" ? 0 : event.key === "End" ? controls.length - 1 : Math.max(0, Math.min(controls.length - 1, index + (["ArrowLeft", "ArrowUp"].includes(event.key) ? -1 : 1)));
        event.preventDefault(); controls[next]?.focus();
      } : undefined}>
      {laid.parts}
      {control(outputWire, "Выходное соединение сети", <>
        <rect x={right - 5} y={laid.outY - 8} width={30} height={16} fill="transparent" />
        <path d={`M ${right - 5} ${laid.outY} H ${right + 25}`} fill="none" stroke="transparent" strokeWidth={16} />
        <path d={`M ${right - 16} ${laid.outY} H ${right + 25}`} pointerEvents="none" fill="none" stroke={same(props.selected, outputWire) ? "var(--primary)" : "var(--muted-foreground)"} strokeWidth={same(props.selected, outputWire) ? 3 : 1.5} />
      </>)}
      {control(target, `Результат ${props.target}`, <>
        <rect x={right + 25} y={laid.outY - 15} width={180} height={30} fill={same(props.selected, target) ? "var(--accent)" : "transparent"} />
        <text x={right + 30} y={laid.outY + 4} className="fill-foreground font-mono text-[12px] font-semibold">{props.target.length > 23 ? props.target.slice(0, 22) + "…" : props.target || "?"}</text>
      </>, { x: right + 105, y: laid.outY, value: props.target, list: "fbd-names" })}
      {edits}
    </svg>
  </div>;
}
