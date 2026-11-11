import { type FbdFunctionBlock, type FbdModel, type FbdNode } from "@/lib/plc";
import { fbdDefinition, fbdInputNames, fbdOutputNames, fbdDefaultValue } from "./fbd-library";
import { freshName, fbdInstances } from "./graphical-declarations";

export const FBD_OPS: Record<string, number> = {
  AND: -2, OR: -2, XOR: -2, NOT: 1, ADD: -2, SUB: 2, MUL: -2, DIV: 2, MOD: 2,
  GT: 2, GE: 2, LT: 2, LE: 2, EQ: 2, NE: 2, MIN: -2, MAX: -2, SEL: 3, LIMIT: 3, MOVE: 1, ABS: 1,
};
export const FBD_SYMBOLS: Record<string, string> = { AND: "&", OR: "≥1", XOR: "=1", ADD: "+", SUB: "−", MUL: "×", DIV: "÷", GT: ">", GE: "≥", LT: "<", LE: "≤", EQ: "=", NE: "≠" };
export const FBD_ARG_NAMES: Record<string, string[]> = { SEL: ["G", "IN0", "IN1"], LIMIT: ["MN", "IN", "MX"] };
export type FbdPath = (number | string)[];
export type FbdSelection = { network: number; path: FbdPath; kind: "node" | "input" | "output" | "wire" | "instance" | "target" };

export function fbdChildren(node: FbdNode): [number | string, FbdNode][] {
  return node.kind === "op" ? node.args.map((arg, index) => [index, arg]) : node.kind === "fb" ? Object.entries(node.inputs) : [];
}

export function fbdNodeAt(root: FbdNode, path: FbdPath): FbdNode | undefined {
  let node: FbdNode | undefined = root;
  for (const key of path) node = node?.kind === "op" && typeof key === "number" ? node.args[key] : node?.kind === "fb" && typeof key === "string" ? node.inputs[key] : undefined;
  return node;
}

export function changeFbdNode(root: FbdNode, path: FbdPath, change: (node: FbdNode) => FbdNode): FbdNode {
  if (!path.length) return change(root);
  const [key, ...rest] = path;
  if (root.kind === "op" && typeof key === "number" && root.args[key]) return { ...root, args: root.args.map((node, index) => index === key ? changeFbdNode(node, rest, change) : node) };
  if (root.kind === "fb" && typeof key === "string" && root.inputs[key]) return { ...root, inputs: { ...root.inputs, [key]: changeFbdNode(root.inputs[key], rest, change) } };
  return root;
}

export function defaultFbdNode(kind: FbdNode["kind"], name = ""): FbdNode {
  if (kind === "var") return { kind, name };
  if (kind === "const") return { kind, value: "0" };
  if (kind === "ref") return { kind, network: name };
  return makeFbdBlock(kind === "op" ? "AND" : "TON");
}

function defaultPin(pin: string): FbdNode {
  return { kind: "const", value: pin === "PT" ? "T#1s" : pin === "PV" ? "1" : "FALSE" };
}

export function makeFbdBlock(type: string, first: FbdNode = { kind: "var", name: "" }, blocks: FbdFunctionBlock[] = []): FbdNode {
  if (type in FBD_OPS) return { kind: "op", op: type, args: [first, ...Array.from({ length: Math.abs(FBD_OPS[type]) - 1 }, () => defaultFbdNode("var"))] };
  const custom = fbdDefinition(type, blocks);
  return { kind: "fb", type, instance: "", output: fbdOutputNames(type, blocks)[0],
    inputs: Object.fromEntries(fbdInputNames(type, blocks).flatMap((pin, index) => index > 0 && custom?.inputs[index].defaultExpression ? [] : [[pin, index === 0 ? first : custom ? { kind: "const" as const, value: fbdDefaultValue(custom.inputs[index]) } : defaultPin(pin)]])) };
}

/** Wrap a subtree: its original computation and FB instance are preserved once. */
export function insertFbdBlock(root: FbdNode, path: FbdPath, type: string, blocks: FbdFunctionBlock[] = []): FbdNode {
  return changeFbdNode(root, path, (node) => makeFbdBlock(type, node, blocks));
}

/** Replace a block while retaining compatible named ports or positional inputs. */
export function replaceFbdBlock(node: FbdNode, type: string, blocks: FbdFunctionBlock[] = []): FbdNode {
  const children = fbdChildren(node).map(([, child]) => child);
  const next = makeFbdBlock(type, children[0], blocks);
  if (next.kind === "op") {
    const count = FBD_OPS[type] < 0 ? Math.max(children.length, 2) : FBD_OPS[type];
    next.args = Array.from({ length: count }, (_, index) => children[index] ?? defaultFbdNode("var"));
  } else if (next.kind === "fb" && node.kind === "fb") {
    const firstPin = fbdInputNames(type, blocks)[0];
    const defaults = next.inputs;
    const previousInputs = new Map(Object.entries(node.inputs).map(([pin, child]) => [pin.toUpperCase(), child]));
    next.inputs = Object.fromEntries(fbdInputNames(type, blocks).flatMap((pin) => {
      const value = previousInputs.get(pin.toUpperCase()) ?? (pin === firstPin ? children[0] ?? defaultFbdNode("var") : defaults[pin]);
      return value ? [[pin, value]] : [];
    }));
    if (node.type === type) next.instance = node.instance;
    if (fbdOutputNames(type, blocks).some((pin) => pin.toLowerCase() === node.output.toLowerCase())) next.output = node.output;
  }
  return next;
}

export function removeFbdBlock(root: FbdNode, path: FbdPath): FbdNode {
  return changeFbdNode(root, path, (node) => fbdChildren(node)[0]?.[1] ?? defaultFbdNode("var"));
}

function mapNodes(node: FbdNode, fn: (node: FbdNode) => FbdNode): FbdNode {
  const next = node.kind === "op" ? { ...node, args: node.args.map((child) => mapNodes(child, fn)) }
    : node.kind === "fb" ? { ...node, inputs: Object.fromEntries(Object.entries(node.inputs).map(([pin, child]) => [pin, mapNodes(child, fn)])) } : node;
  return fn(next);
}

export function renameFbdTarget(model: FbdModel, index: number, target: string): FbdModel {
  const network = model.networks[index];
  return { ...model, networks: model.networks.map((item, position) => ({ ...item, ...(position === index ? { target } : {}),
    expr: mapNodes(item.expr, (node) => node.kind === "ref" && !network.id && node.network.toLowerCase() === network.target.toLowerCase() ? { ...node, network: target } : node) })) };
}

export function duplicateFbdNetwork(model: FbdModel, index: number): FbdModel {
  const original = model.networks[index];
  const copy = structuredClone(original);
  delete copy.id;
  const used = new Set([...model.variables.map((item) => item.name), ...model.networks.flatMap((item) => [item.target, ...fbdInstances(item.expr).map((instance) => instance.name)])].map((name) => name.toLowerCase()));
  copy.target = freshName(`${original.target}_copy`, used); used.add(copy.target.toLowerCase());
  const instances = new Map<string, string>();
  fbdInstances(copy.expr).forEach((item) => { const name = freshName(`${item.name}_copy`, used); used.add(name.toLowerCase()); instances.set(item.name.toLowerCase(), name); });
  copy.expr = mapNodes(copy.expr, (node) => {
    if (node.kind === "fb") return { ...node, instance: instances.get(node.instance.toLowerCase()) ?? node.instance };
    if (node.kind === "var") {
      const [root, ...members] = node.name.split(".");
      if (members.length && instances.has(root.toLowerCase())) return { ...node, name: [instances.get(root.toLowerCase()), ...members].join(".") };
    }
    return node;
  });
  return { ...model, networks: [...model.networks.slice(0, index + 1), copy, ...model.networks.slice(index + 1)] };
}
