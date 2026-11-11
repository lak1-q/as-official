import { FB_INPUTS, FB_OUTPUTS, type FbdFunctionBlock, type PlcVariable } from "@/lib/plc";

export function fbdDefinition(type: string, blocks: FbdFunctionBlock[] = []) {
  return blocks.find((block) => block.name.toUpperCase() === type.toUpperCase());
}
export function fbdInputNames(type: string, blocks: FbdFunctionBlock[] = []): string[] {
  return FB_INPUTS[type.toUpperCase()] ?? fbdDefinition(type, blocks)?.inputs.map((port) => port.name) ?? [];
}
export function fbdOutputNames(type: string, blocks: FbdFunctionBlock[] = []): string[] {
  return FB_OUTPUTS[type.toUpperCase()] ?? fbdDefinition(type, blocks)?.outputs.map((port) => port.name) ?? [];
}
export function fbdPortType(type: string, pin: string, blocks: FbdFunctionBlock[] = []) {
  const custom = fbdDefinition(type, blocks);
  if (custom) return [...custom.inputs, ...custom.outputs].find((port) => port.name.toLowerCase() === pin.toLowerCase())?.type ?? "BOOL";
  return ["PT", "ET"].includes(pin.toUpperCase()) ? "TIME" : ["PV", "CV"].includes(pin.toUpperCase()) ? "INT" : "BOOL";
}
export function fbdDefaultValue(port: PlcVariable): string {
  return port.init ?? (port.type === "BOOL" ? "FALSE" : port.type === "TIME" ? "T#0ms" : port.type.startsWith("STRING") ? "''" : "0");
}
