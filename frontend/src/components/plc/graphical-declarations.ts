import type { FbdModel, FbdNode, PlcModel, PlcVariable, SfcModel } from "@/lib/plc";
import { fbdPortType } from "./fbd-library";
import { appendDeclarations, declarationHints, ldDeclarations, maskDeclarations } from "./ld-declarations";

export type GraphicalLanguage = "LD" | "FBD" | "SFC";

export function fbdInstances(node: FbdNode): PlcVariable[] {
  if (node.kind === "fb") return [{ name: node.instance, type: node.type }, ...Object.values(node.inputs).flatMap(fbdInstances)];
  return node.kind === "op" ? node.args.flatMap(fbdInstances) : [];
}

export function graphicalDeclarations(language: GraphicalLanguage, model: PlcModel): string {
  if (model.declarations !== undefined) return model.declarations;
  if (language === "LD") return ldDeclarations(model as Extract<PlcModel, { rungs: unknown }>);
  const implicit = language === "FBD" ? (model as FbdModel).networks.flatMap((net) => fbdInstances(net.expr))
    : (model as SfcModel).steps.flatMap((step) => [{ name: `${step.name}_X`, type: "BOOL" }, { name: `${step.name}_T`, type: "TIME" }]);
  const base = `PROGRAM ${language}_Program\nVAR\n${model.variables.map((item) => `    ${item.name} : ${item.type}${item.init ? ` := ${item.init}` : ""};\n`).join("")}END_VAR`;
  return appendDeclarations(base, implicit);
}

export function freshName(prefix: string, names: Iterable<string>) {
  const used = new Set([...names].map((name) => name.toLowerCase()));
  let number = 1;
  while (used.has(`${prefix}${number}`.toLowerCase())) number++;
  return `${prefix}${number}`;
}

const numeric = (type?: string) => !!type && /^(S?INT|DINT|LINT|USINT|UINT|UDINT|ULINT|REAL|LREAL|BYTE|WORD|DWORD|LWORD)$/.test(type);
function literalType(value: string) {
  const text = value.trim().toUpperCase();
  if (/^(TIME|T)#/.test(text)) return "TIME";
  if (/^(TRUE|FALSE)$/.test(text)) return "BOOL";
  if (text.startsWith("'")) return "STRING";
  const typed = text.match(/^(REAL|LREAL|SINT|INT|DINT|LINT|USINT|UINT|UDINT|ULINT|BYTE|WORD|DWORD|LWORD)#/);
  if (typed) return typed[1];
  return /[.E]/.test(text) && !/^\d+#/.test(text) ? "REAL" : "DINT";
}

/** Infer editor defaults from ports; explicit declarations remain authoritative. */
export function declareFbdElements(original: FbdModel): FbdModel {
  const model = structuredClone(original);
  let source = graphicalDeclarations("FBD", model);
  const existing = new Map(declarationHints(source).map((item) => [item.name.toLowerCase(), item.type]));
  const autoTypes = { ...model.autoTypes };
  const pinTypeFor = (type: string, pin: string) => fbdPortType(type, pin, model.functionBlocks);
  const candidates = new Map<string, PlcVariable>();
  const used = new Set(existing.keys());
  const reserve = (node: FbdNode) => {
    if (node.kind === "var") used.add(node.name.toLowerCase());
    if (node.kind === "fb") { used.add(node.instance.toLowerCase()); Object.values(node.inputs).forEach(reserve); }
    if (node.kind === "op") node.args.forEach(reserve);
  };
  model.networks.forEach((net) => { used.add(net.target.toLowerCase()); reserve(net.expr); });
  const fresh = (prefix: string) => { const name = freshName(prefix, used); used.add(name.toLowerCase()); return name; };
  const add = (name: string, type: string) => {
    if (/^[A-Za-z_]\w*$/.test(name) && !["TRUE", "FALSE"].includes(name.toUpperCase())) candidates.set(name.toLowerCase(), { name, type });
  };
  const known = (name: string) => {
    const [root, member] = name.toLowerCase().split(".");
    if (member) return pinTypeFor(existing.get(root) ?? candidates.get(root)?.type ?? "", member);
    return candidates.get(root)?.type ?? existing.get(root);
  };
  const hint = (node: FbdNode, visited = new Set<string>()): string | undefined => {
    if (node.kind === "var") return known(node.name);
    if (node.kind === "const") return literalType(node.value);
    if (node.kind === "fb") return pinTypeFor(node.type, node.output);
    if (node.kind === "ref") {
      const key = node.network.toLowerCase();
      if (visited.has(key)) return undefined;
      const net = model.networks.find((item) => (item.id ?? item.target).toLowerCase() === key);
      return net ? known(net.target) ?? hint(net.expr, new Set([...visited, key])) : undefined;
    }
    if (["GT", "GE", "LT", "LE", "EQ", "NE"].includes(node.op)) return "BOOL";
    if (["AND", "OR", "XOR", "NOT"].includes(node.op)) return node.args.map((arg) => hint(arg, visited)).find(numeric) ?? "BOOL";
    if (["MOVE", "SEL"].includes(node.op)) return node.args.slice(node.op === "SEL" ? 1 : 0).map((arg) => hint(arg, visited)).find(Boolean);
    return node.args.slice(node.op === "SEL" ? 1 : 0).map((arg) => hint(arg, visited)).find(numeric) ?? "DINT";
  };
  const walk = (node: FbdNode, expected?: string): string => {
    if (node.kind === "var") {
      if (!node.name) node.name = fresh("Input");
      const manual = !autoTypes[node.name.toLowerCase()] ? known(node.name) : undefined;
      const type = manual ?? expected ?? known(node.name) ?? "BOOL";
      add(node.name, type); return type;
    }
    if (node.kind === "const") return literalType(node.value);
    if (node.kind === "ref") return hint(node) ?? expected ?? "BOOL";
    if (node.kind === "fb") {
      if (!node.instance) node.instance = fresh(["TON", "TOF", "TP"].includes(node.type) ? "T" : node.type.startsWith("CT") ? "C" : "FB");
      add(node.instance, node.type);
      Object.entries(node.inputs).forEach(([pin, child]) => walk(child, pinTypeFor(node.type, pin)));
      return pinTypeFor(node.type, node.output);
    }
    const compare = ["GT", "GE", "LT", "LE", "EQ", "NE"].includes(node.op);
    const logical = ["AND", "OR", "XOR", "NOT"].includes(node.op);
    const inferred = hint(node);
    const type = compare ? "BOOL" : logical ? numeric(expected) ? expected! : inferred ?? "BOOL"
      : node.op === "MOVE" || node.op === "SEL" ? expected ?? inferred ?? "DINT"
      : numeric(expected) ? expected! : numeric(inferred) ? inferred! : "DINT";
    const argsType = compare ? node.args.map((arg) => hint(arg)).find((item) => item && (["EQ", "NE"].includes(node.op) || item !== "BOOL")) ?? "DINT" : type;
    node.args.forEach((arg, index) => walk(arg, node.op === "SEL" && index === 0 ? "BOOL" : argsType));
    return type;
  };
  for (const net of model.networks) {
    if (!net.target) net.target = fresh("Output");
    const type = walk(net.expr, autoTypes[net.target.toLowerCase()] ? undefined : existing.get(net.target.toLowerCase()));
    add(net.target, type);
  }
  for (const [key, item] of candidates) {
    const previous = existing.get(key);
    if (!previous) autoTypes[key] = item.type;
    else if (autoTypes[key] === previous && previous !== item.type) {
      // Only declarations originally generated by the editor can change type.
      const pattern = new RegExp(`\\b${item.name}\\s*:\\s*(${previous})\\b`, "i");
      const found = pattern.exec(maskDeclarations(source));
      if (found) {
        const offset = found.index + found[0].length - found[1].length;
        source = source.slice(0, offset) + item.type + source.slice(offset + previous.length);
        autoTypes[key] = item.type;
      }
    }
  }
  source = appendDeclarations(source, [...candidates.values()]);
  return { ...model, declarations: source, variables: declarationHints(source), autoTypes };
}

export function declareSfcElements(original: SfcModel): SfcModel {
  const model = structuredClone(original);
  let source = graphicalDeclarations("SFC", model);
  const used = new Set([...declarationHints(source).map((item) => item.name), ...model.steps.flatMap((step) => step.actions.map((action) => action.var ?? ""))].map((name) => name.toLowerCase()));
  const candidates: PlcVariable[] = [];
  for (const step of model.steps) {
    candidates.push({ name: `${step.name}_X`, type: "BOOL" }, { name: `${step.name}_T`, type: "TIME" });
    for (const action of step.actions) if (action.code === undefined) {
      if (!action.var) { action.var = freshName("Action", used); used.add(action.var.toLowerCase()); }
      candidates.push({ name: action.var, type: "BOOL" });
    }
  }
  for (const transition of model.transitions) if (/^[A-Za-z_]\w*$/.test(transition.condition.trim())) candidates.push({ name: transition.condition.trim(), type: "BOOL" });
  source = appendDeclarations(source, candidates);
  return { ...model, declarations: source, variables: declarationHints(source) };
}

/** Rename step state references without touching comments or string literals. */
export function renameStepReferences(model: SfcModel, from: string, to: string): SfcModel {
  const names = new Map([[`${from}_x`.toLowerCase(), `${to}_X`], [`${from}_t`.toLowerCase(), `${to}_T`]]);
  const replace = (source: string) => {
    const masked = maskDeclarations(source);
    return source.replace(/\b[A-Za-z_]\w*\b/g, (word, offset: number) => masked.slice(offset, offset + word.length) === word ? names.get(word.toLowerCase()) ?? word : word);
  };
  const originalNames = { ...model, steps: model.steps.map((step) => step.name === to ? { ...step, name: from } : step) };
  return { ...model, declarations: replace(graphicalDeclarations("SFC", originalNames)),
    steps: model.steps.map((step) => ({ ...step, actions: step.actions.map((action) => ({ ...action, ...(action.code !== undefined ? { code: replace(action.code) } : action.var ? { var: replace(action.var) } : {}) })) })),
    transitions: model.transitions.map((transition) => ({ ...transition, condition: replace(transition.condition) })) };
}
