import type { FbdFunctionBlock, FbdModel, FbdNode } from "@/lib/plc";
import { declarationHints, maskDeclarations } from "./ld-declarations";
import { graphicalDeclarations } from "./graphical-declarations";
import { replaceFbdBlock } from "./fbd-model";

export function renameBlockType(source: string, from: string, to: string) {
  const masked = maskDeclarations(source);
  const pattern = new RegExp(`(:\\s*)${from}\\b`, "gi");
  const positions = [...masked.matchAll(pattern)].reverse();
  for (const match of positions) {
    const index = match.index! + match[1].length;
    source = source.slice(0, index) + to + source.slice(index + from.length);
  }
  return source;
}

export function updateFbdDefinitions(model: FbdModel, blocks: FbdFunctionBlock[], previous?: string, nextName?: string): FbdModel {
  const walk = (node: FbdNode): FbdNode => {
    if (node.kind === "op") return { ...node, args: node.args.map(walk) };
    if (node.kind !== "fb") return node;
    const targetType = previous && node.type.toUpperCase() === previous.toUpperCase() ? nextName ?? node.type : node.type;
    const definition = blocks.find((block) => block.name.toUpperCase() === targetType.toUpperCase());
    const next = definition ? { ...replaceFbdBlock(node, targetType, blocks), instance: node.instance } : node;
    return next.kind === "fb" ? { ...next, inputs: Object.fromEntries(Object.entries(next.inputs).map(([pin, child]) => [pin, walk(child)])) } : next;
  };
  const renamed = previous && nextName && previous !== nextName;
  const source = graphicalDeclarations("FBD", model);
  const declarations = renamed ? renameBlockType(source, previous, nextName) : source;
  return { ...model, functionBlocks: blocks, declarations, variables: declarationHints(declarations),
    autoTypes: Object.fromEntries(Object.entries(model.autoTypes ?? {}).map(([name, type]) => [name, renamed && type === previous ? nextName : type])),
    networks: model.networks.map((network) => ({ ...network, expr: walk(network.expr) })) };
}
