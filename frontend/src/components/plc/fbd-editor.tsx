import { Plus } from "lucide-react";
import { useState, type ReactNode } from "react";
import { FB_INPUTS, FB_OUTPUTS, variableSuggestions, type FbdModel, type FbdNode } from "@/lib/plc";
import { MiniButton, MiniInput, MiniSelect, RemoveButton, Suggestions } from "./controls";
import { VariablesEditor } from "./variables-editor";

/** Блоки FBD и число входов: -2 — «не меньше двух». */
const OPS: Record<string, number> = {
  AND: -2, OR: -2, XOR: -2, NOT: 1, ADD: -2, SUB: 2, MUL: -2, DIV: 2, MOD: 2,
  GT: 2, GE: 2, LT: 2, LE: 2, EQ: 2, NE: 2, MIN: -2, MAX: -2, SEL: 3, LIMIT: 3, MOVE: 1, ABS: 1,
};
const OP_SYMBOL: Record<string, string> = { AND: "&", OR: "≥1", XOR: "=1", ADD: "+", SUB: "−", MUL: "×", DIV: "÷", GT: ">", GE: "≥", LT: "<", LE: "≤", EQ: "=", NE: "≠" };
const ARG_NAMES: Record<string, string[]> = { SEL: ["G", "IN0", "IN1"], LIMIT: ["MN", "IN", "MX"] };

function defaultNode(kind: FbdNode["kind"], name = ""): FbdNode {
  if (kind === "ref") return { kind, network: name };
  if (kind === "var") return { kind, name };
  if (kind === "const") return { kind, value: "0" };
  if (kind === "op") return { kind, op: "AND", args: [defaultNode("var", name), defaultNode("var", name)] };
  return { kind: "fb", type: "TON", instance: "T1", output: "Q", inputs: { IN: defaultNode("var", name), PT: { kind: "const", value: "T#1s" } } };
}

// ================================================================ диаграмма

const COL = 120;
const ROW = 30;

type Laid = { height: number; outY: number; parts: ReactNode[] };

function depthOf(node: FbdNode): number {
  if (node.kind === "op") return 1 + Math.max(0, ...node.args.map(depthOf));
  if (node.kind === "fb") return 1 + Math.max(0, ...Object.values(node.inputs).map(depthOf));
  return 0;
}

/** Раскладка дерева справа налево: блок по центру своих входов, провода — ломаными. */
function layout(node: FbdNode, depth: number, maxDepth: number, top: number, key: string): Laid {
  const right = (maxDepth - depth + 1) * COL;
  if (node.kind === "var" || node.kind === "const" || node.kind === "ref") {
    const y = top + ROW / 2;
    const label = node.kind === "var" ? node.name || "?" : node.kind === "ref" ? `↗ ${node.network || "?"}` : node.value;
    return {
      height: ROW,
      outY: y,
      parts: [
        <text key={key} x={right - 4} y={y + 4} textAnchor="end" className={node.kind === "const" ? "fill-primary font-mono text-[11px]" : "fill-foreground font-mono text-[11px]"}>
          {label}
        </text>,
      ],
    };
  }
  const children = node.kind === "op" ? node.args : Object.values(node.inputs);
  const pins = node.kind === "op" ? (ARG_NAMES[node.op] ?? children.map(() => "")) : Object.keys(node.inputs);
  let cursor = top + (node.kind === "fb" ? 16 : 0);
  const parts: ReactNode[] = [];
  const pinYs: number[] = [];
  children.forEach((child, i) => {
    const laid = layout(child, depth + 1, maxDepth, cursor, `${key}.${i}`);
    parts.push(...laid.parts);
    pinYs.push(laid.outY);
    cursor += laid.height;
  });
  const height = Math.max(cursor - top, ROW * 1.5);
  const boxLeft = right - COL + 24;
  const boxRight = right - 10;
  const boxTop = top + (node.kind === "fb" ? 16 : 2);
  const boxBottom = top + height - 2;
  const outY = (boxTop + boxBottom) / 2;
  const childRight = (maxDepth - depth) * COL;
  const title = node.kind === "op" ? (OP_SYMBOL[node.op] ?? node.op) : node.type;
  // Сначала блок, поверх — подписи входов: иначе прямоугольник их закроет.
  parts.push(
    <rect key={`${key}.box`} x={boxLeft} y={boxTop} width={boxRight - boxLeft} height={boxBottom - boxTop} rx={4} className="fill-card stroke-foreground stroke-[1.5]" />,
    <text key={`${key}.t`} x={(boxLeft + boxRight) / 2 + (pins.some(Boolean) ? 8 : 0)} y={outY + 4} textAnchor="middle" className="fill-foreground text-[12px] font-semibold">
      {title}
    </text>,
  );
  pinYs.forEach((y, i) => {
    parts.push(<path key={`${key}.w${i}`} d={`M ${childRight - 2} ${y} H ${boxLeft}`} className="fill-none stroke-muted-foreground stroke-[1.5]" />);
    if (pins[i]) parts.push(<text key={`${key}.p${i}`} x={boxLeft + 3} y={y + 3} className="fill-muted-foreground text-[9px]">{pins[i]}</text>);
  });
  if (node.kind === "fb") {
    parts.push(
      <text key={`${key}.i`} x={(boxLeft + boxRight) / 2} y={top + 11} textAnchor="middle" className="fill-primary font-mono text-[10px]">
        {node.instance}
      </text>,
      <text key={`${key}.o`} x={boxRight - 3} y={outY - 6} textAnchor="end" className="fill-muted-foreground text-[9px]">
        {node.output}
      </text>,
    );
  }
  return { height, outY, parts };
}

export function FbdDiagram({ target, expr }: { target: string; expr: FbdNode }) {
  const maxDepth = depthOf(expr);
  const laid = layout(expr, 0, maxDepth, 4, "n");
  const width = (maxDepth + 1) * COL + 110;
  const height = laid.height + 8;
  const right = (maxDepth + 1) * COL;
  return (
    <div className="overflow-x-auto rounded-xl border bg-card p-2">
      <svg viewBox={`0 0 ${width} ${height}`} width={width} height={height} className="mx-auto block max-w-none" role="img" aria-label={`Сеть: ${target}`}>
        {laid.parts}
        <path d={`M ${right - 10} ${laid.outY} H ${right + 20}`} className="fill-none stroke-muted-foreground stroke-[1.5]" />
        <text x={right + 24} y={laid.outY + 4} className="fill-foreground font-mono text-[12px] font-semibold">
          {target || "?"}
        </text>
      </svg>
    </div>
  );
}

// ================================================================ редактор узла

function NodeEditor({ node, onChange, label }: { node: FbdNode; onChange: (n: FbdNode) => void; label?: string }) {
  return (
    <div className="grid gap-1.5 border-l-2 border-primary/30 pl-2">
      <div className="flex flex-wrap items-center gap-1.5">
        {label && <span className="w-9 font-mono text-xs text-muted-foreground">{label}</span>}
        <MiniSelect aria-label="Вид входа" value={node.kind} onChange={(e) => onChange(defaultNode(e.target.value as FbdNode["kind"]))}>
          <option value="var">переменная</option>
          <option value="const">константа</option>
          <option value="op">блок</option>
          <option value="fb">ФБ</option>
          <option value="ref">выход сети</option>
        </MiniSelect>
        {node.kind === "var" && (
          <MiniInput className="w-28" list="fbd-names" aria-label="Переменная" value={node.name} onChange={(e) => onChange({ ...node, name: e.target.value })} />
        )}
        {node.kind === "ref" && (
          <MiniInput className="w-28" list="fbd-names" aria-label="Связанная сеть" value={node.network} onChange={(e) => onChange({ ...node, network: e.target.value })} />
        )}
        {node.kind === "const" && (
          <MiniInput className="w-24" aria-label="Константа" value={node.value} onChange={(e) => onChange({ ...node, value: e.target.value })} />
        )}
        {node.kind === "op" && (
          <MiniSelect
            aria-label="Блок"
            value={node.op}
            onChange={(e) => {
              const op = e.target.value;
              const arity = Math.abs(OPS[op]);
              const args = node.args.slice(0, OPS[op] < 0 ? Math.max(arity, node.args.length) : arity);
              while (args.length < arity) args.push(defaultNode("var"));
              onChange({ ...node, op, args });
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
                const type = e.target.value;
                onChange({ ...node, type, output: FB_OUTPUTS[type][0], inputs: Object.fromEntries(FB_INPUTS[type].slice(0, 1).map((p) => [p, defaultNode("var")])) });
              }}
            >
              {Object.keys(FB_INPUTS).map((t) => (
                <option key={t}>{t}</option>
              ))}
            </MiniSelect>
            <MiniInput className="w-20" aria-label="Имя экземпляра" value={node.instance} onChange={(e) => onChange({ ...node, instance: e.target.value })} />
            <span className="text-xs text-muted-foreground">выход</span>
            <MiniSelect aria-label="Выход блока" value={node.output} onChange={(e) => onChange({ ...node, output: e.target.value })}>
              {FB_OUTPUTS[node.type].map((o) => (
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
              <NodeEditor label={ARG_NAMES[node.op]?.[i] ?? `in${i + 1}`} node={arg} onChange={(a) => onChange({ ...node, args: node.args.map((x, j) => (j === i ? a : x)) })} />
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
        FB_INPUTS[node.type].map((pin) =>
          node.inputs[pin] ? (
            <div key={pin} className="flex items-start gap-1">
              <div className="flex-1">
                <NodeEditor label={pin} node={node.inputs[pin]} onChange={(a) => onChange({ ...node, inputs: { ...node.inputs, [pin]: a } })} />
              </div>
              <RemoveButton
                label={`Убрать вход ${pin}`}
                onClick={() => onChange({ ...node, inputs: Object.fromEntries(Object.entries(node.inputs).filter(([k]) => k !== pin)) })}
              />
            </div>
          ) : (
            <MiniButton key={pin} className="justify-self-start" onClick={() => onChange({ ...node, inputs: { ...node.inputs, [pin]: pin === "PT" ? { kind: "const", value: "T#1s" } : defaultNode("var") } })}>
              <Plus aria-hidden /> {pin}
            </MiniButton>
          ),
        )}
    </div>
  );
}

// ================================================================ редактор программы

function instancesOf(node: FbdNode, out: { name: string; type: string }[]) {
  if (node.kind === "fb") {
    out.push({ name: node.instance, type: node.type });
    Object.values(node.inputs).forEach((n) => instancesOf(n, out));
  } else if (node.kind === "op") node.args.forEach((n) => instancesOf(n, out));
  return out;
}

export function FbdEditor({ value, onChange, showVariables = true }: { value: FbdModel; onChange: (m: FbdModel) => void; showVariables?: boolean }) {
  const [selected, setSelected] = useState(0);
  const active = Math.min(selected, Math.max(0, value.networks.length - 1));
  const instances = value.networks.flatMap((n) => instancesOf(n.expr, []));
  const setNetwork = (i: number, patch: Partial<FbdModel["networks"][number]>) =>
    onChange({ ...value, networks: value.networks.map((n, j) => (j === i ? { ...n, ...patch } : n)) });
  return (
    <div className="grid gap-4" data-testid="fbd-editor">
      {showVariables && <VariablesEditor value={value.variables} onChange={(variables) => onChange({ ...value, variables })} />}
      <Suggestions id="fbd-names" names={variableSuggestions(value.variables, instances)} />
      {value.networks.map((network, i) => (
        <div key={i} className="grid gap-3 rounded-xl border p-3" data-testid="fbd-network" data-selected={active === i} onClick={() => setSelected(i)}>
          <div className="flex items-center gap-2 text-sm">
            <span className="font-semibold">Сеть {i + 1}</span>
            <span className="text-muted-foreground">результат в</span>
            <MiniInput className="w-28" list="fbd-names" aria-label="Выход сети" value={network.target} onChange={(e) => setNetwork(i, { target: e.target.value })} />
            <span className="flex-1" />
            <RemoveButton label={`Удалить сеть ${i + 1}`} onClick={() => onChange({ ...value, networks: value.networks.filter((_, j) => j !== i) })} />
          </div>
          <div role="button" tabIndex={0} aria-label={`Выбрать сеть ${i + 1}`} aria-pressed={active === i} onClick={() => setSelected(i)} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setSelected(i); } }}><FbdDiagram target={network.target} expr={network.expr} /></div>
          {active === i && <div className="plc-fbd-properties"><div className="plc-pane-title">Свойства сети {i + 1}</div><NodeEditor node={network.expr} onChange={(expr) => setNetwork(i, { expr })} /></div>}
        </div>
      ))}
      <MiniButton className="justify-self-start" onClick={() => { setSelected(value.networks.length); onChange({ ...value, networks: [...value.networks, { target: "", expr: defaultNode("op") }] }); }}>
        <Plus aria-hidden /> Сеть
      </MiniButton>
    </div>
  );
}
