import type { LdModel, PlcVariable } from "@/lib/plc";
import { LD_BLOCKS, outputsOf } from "./ld-model";

/** Mask comments and strings while preserving offsets for insertion and hints.
 * Execution always uses the server's ST parser, never these editor hints. */
export function maskDeclarations(source: string) {
  let result = "", comment = 0, quoted = false;
  for (let i = 0; i < source.length; i++) {
    const char = source[i], next = source[i + 1];
    if (!quoted && char === "(" && next === "*") { comment++; result += "  "; i++; }
    else if (comment && char === "*" && next === ")") { comment--; result += "  "; i++; }
    else if (comment) result += char === "\n" ? "\n" : " ";
    else if (!quoted && char === "/" && next === "/") {
      while (i < source.length && source[i] !== "\n") { result += " "; i++; }
      if (i < source.length) result += "\n";
    } else if (quoted && char === "$" && next) { result += "  "; i++; }
    else if (char === "'") { quoted = !quoted; result += " "; }
    else result += quoted && char !== "\n" ? " " : char;
  }
  return result;
}

export function declarationHints(source: string): PlcVariable[] {
  const masked = maskDeclarations(source);
  const pattern = /\b([A-Za-z_]\w*(?:\s*,\s*[A-Za-z_]\w*)*)\s*(?:AT\s+%[IQM][XBWDL]?\d+(?:\.\d+)?\s*)?:\s*([A-Za-z_]\w*(?:\s*\[[^\]]*\])?)/gi;
  return [...masked.matchAll(pattern)].flatMap((match) => {
    const end = match.index! + match[0].length;
    const semicolon = masked.indexOf(";", end);
    const initializer = semicolon >= 0 ? source.slice(end, semicolon).match(/^\s*:=\s*([\s\S]*)$/)?.[1].trim() : undefined;
    return match[1].split(",").map((name) => ({ name: name.trim(), type: match[2].replace(/\s+/g, "").toUpperCase(), ...(initializer ? { init: initializer } : {}) }));
  });
}

export function appendDeclarations(source: string, candidates: PlcVariable[]): string {
  const names = new Set(declarationHints(source).map((item) => item.name.toLowerCase()));
  const additions = candidates.filter((item) => {
    if (!/^[A-Za-z_]\w*$/.test(item.name) || ["TRUE", "FALSE"].includes(item.name.toUpperCase()) || names.has(item.name.toLowerCase())) return false;
    names.add(item.name.toLowerCase()); return true;
  });
  if (additions.length) {
    // Use a fresh VAR section so automatic variables never become CONSTANT or
    // VAR_INPUT because of the section the user happened to edit last.
    const masked = maskDeclarations(source);
    const sections = [...masked.matchAll(/\b(VAR(?:_INPUT|_OUTPUT|_IN_OUT|_TEMP|_GLOBAL)?)(\s+CONSTANT)?\b|\bEND_VAR\b/gi)];
    let ordinary = false, insertion = -1;
    for (const token of sections) {
      if (token[0].toUpperCase() === "END_VAR") { if (ordinary) insertion = token.index!; ordinary = false; }
      else ordinary = token[1].toUpperCase() === "VAR" && !token[2];
    }
    const lines = additions.map((item) => `    ${item.name} : ${item.type};\n`).join("");
    source = insertion >= 0 ? source.slice(0, insertion) + lines + source.slice(insertion) : source + `\nVAR\n${lines}END_VAR`;
  }
  return source;
}

export function ldDeclarations(model: LdModel): string {
  if (model.declarations !== undefined) return model.declarations;
  const variables = [...model.variables];
  const names = new Set(variables.map((item) => item.name.toLowerCase()));
  for (const output of model.rungs.flatMap(outputsOf)) {
    const type = LD_BLOCKS[output.kind]?.name;
    if (type && output.var && !names.has(output.var.toLowerCase())) {
      variables.push({ name: output.var, type }); names.add(output.var.toLowerCase());
    }
  }
  return `PROGRAM LD_Program\nVAR\n${variables.map((item) => `    ${item.name} : ${item.type}${item.init ? ` := ${item.init}` : ""};\n`).join("")}END_VAR`;
}

/** Append missing declarations without reformatting the user's text. */
export function declareLdElements(model: LdModel): LdModel {
  let source = ldDeclarations(model);
  const variables = declarationHints(source);
  const names = new Set(variables.map((item) => item.name.toLowerCase()));
  const additions: PlcVariable[] = [];
  const add = (name: string, type: string) => {
    if (!/^[A-Za-z_]\w*$/.test(name) || ["TRUE", "FALSE"].includes(name.toUpperCase()) || names.has(name.toLowerCase())) return;
    additions.push({ name, type }); names.add(name.toLowerCase());
  };
  for (const rung of model.rungs) {
    for (const contact of rung.blocks.flat(2)) add(contact.var, "BOOL");
    for (const output of outputsOf(rung)) add(output.var, LD_BLOCKS[output.kind]?.name ?? "BOOL");
  }
  source = appendDeclarations(source, additions);
  return { ...model, declarations: source, variables: declarationHints(source) };
}

/** Assign names as soon as an element is inserted, before its name is edited. */
export function nameLdElements(model: LdModel): LdModel {
  const used = new Set([...declarationHints(ldDeclarations(model)).map((item) => item.name),
    ...model.rungs.flatMap((rung) => [...rung.blocks.flat(2), ...outputsOf(rung)].map((item) => item.var))].map((name) => name.toLowerCase()));
  const fresh = (prefix: string) => {
    let number = 1;
    while (used.has(`${prefix}${number}`.toLowerCase())) number++;
    const name = `${prefix}${number}`; used.add(name.toLowerCase()); return name;
  };
  for (const rung of model.rungs) {
    for (const contact of rung.blocks.flat(2)) if (!contact.var) contact.var = fresh("Contact");
    for (const output of outputsOf(rung)) if (!output.var) output.var = fresh("Coil");
  }
  return declareLdElements(model);
}
