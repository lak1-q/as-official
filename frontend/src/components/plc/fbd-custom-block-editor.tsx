import { useEffect, useRef, useState } from "react";
import { CodeEditor } from "@/components/code/code-editor";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { api, errorText } from "@/lib/api";
import type { FbdFunctionBlock, PlcError } from "@/lib/plc";
import { freshName } from "./graphical-declarations";
import { maskDeclarations } from "./ld-declarations";
import { renameBlockType } from "./fbd-custom-blocks";

function template(name: string) {
  return `FUNCTION_BLOCK ${name}\nVAR_INPUT\n    Enable : BOOL;\nEND_VAR\nVAR_OUTPUT\n    Q : BOOL;\n    Count : DINT;\nEND_VAR\nVAR\n    Total : DINT;\nEND_VAR\n\nIF Enable THEN\n    Total := Total + 1;\nEND_IF;\nQ := Enable;\nCount := Total;\nEND_FUNCTION_BLOCK\n`;
}

export function FbdCustomBlockEditor({ blocks, initialName, onSave, onClose }: {
  blocks: FbdFunctionBlock[]; initialName?: string;
  onSave: (blocks: FbdFunctionBlock[], previous?: string, next?: string) => void; onClose: () => void;
}) {
  const initial = blocks.findIndex((block) => block.name === initialName);
  const [index, setIndex] = useState(initial);
  const [source, setSource] = useState(initial >= 0 ? blocks[initial].source : template(freshName("CustomBlock", blocks.map((block) => block.name))));
  const [pending, setPending] = useState(false), [message, setMessage] = useState("");
  const [errors, setErrors] = useState<PlcError[]>([]);
  const active = useRef(true);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  const choose = (next: number) => { setIndex(next); setSource(next >= 0 ? blocks[next].source : template(freshName("CustomBlock", blocks.map((block) => block.name)))); setErrors([]); setMessage(""); };
  const save = async () => {
    if (pending) return;
    setPending(true); setMessage(""); setErrors([]);
    const previous = index >= 0 ? blocks[index].name : undefined;
    const candidateName = maskDeclarations(source).match(/\bFUNCTION_BLOCK\s+([A-Za-z_]\w*)/i)?.[1].toUpperCase();
    const definitions = blocks.map((block, number) => ({ source: number === index ? source : previous && candidateName ? renameBlockType(block.source, previous, candidateName) : block.source }));
    if (index < 0) definitions.push({ source });
    try {
      const result = await api<{ ok: boolean; blocks: FbdFunctionBlock[]; errors: PlcError[] }>("/plc/fbd/blocks/check", { method: "POST", body: { blocks: definitions } });
      if (!active.current) return;
      if (!result.ok) { setErrors(result.errors); return; }
      const selected = index < 0 ? result.blocks.length - 1 : index;
      onSave(result.blocks, previous, result.blocks[selected].name);
      setIndex(selected); setSource(result.blocks[selected].source); setMessage("Блок сохранён и доступен в библиотеке FBD.");
    } catch (error) { if (active.current) setMessage(errorText(error, "Не удалось проверить блок")); }
    finally { if (active.current) setPending(false); }
  };
  return <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}><DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl" onKeyDown={(event) => {
    if (["F5", "F11"].includes(event.key) || (event.ctrlKey || event.metaKey) && ["Enter", "s"].includes(event.key)) {
      event.preventDefault(); event.stopPropagation();
      if (event.key === "Enter" || event.key === "s") void save();
    }
  }}><DialogHeader>
    <DialogTitle>Пользовательские функциональные блоки</DialogTitle>
    <DialogDescription>Объявите VAR_INPUT и VAR_OUTPUT, затем напишите реализацию на ST. Локальные переменные VAR сохраняются между циклами отдельно у каждого экземпляра.</DialogDescription>
  </DialogHeader>
    <div className="flex flex-wrap gap-2">
      {blocks.map((block, number) => <button type="button" key={block.name} disabled={pending} aria-pressed={index === number} className="rounded border px-3 py-1 font-mono text-sm hover:bg-accent" onClick={() => choose(number)}>{block.name}</button>)}
      <button type="button" disabled={pending || blocks.length >= 20} className="rounded border px-3 py-1 text-sm hover:bg-accent" onClick={() => choose(-1)}>Новый блок</button>
    </div>
    <div className="max-h-[55vh] overflow-auto"><CodeEditor value={source} onChange={(text) => { setSource(text); setErrors([]); setMessage(""); }} language="st" label="Код пользовательского блока" minHeight="18rem" readOnly={pending}
      errors={errors.filter((error) => error.element_id === `functionBlocks/${index < 0 ? blocks.length : index}`)} /></div>
    {errors.length > 0 && <div role="alert" className="grid gap-1 text-sm text-destructive">{errors.map((error, number) => <p key={number}>{error.where} · строка {error.line}: {error.message}</p>)}</div>}
    {message && <p role="status" className="text-sm">{message}</p>}
    <button type="button" disabled={pending || !source.trim()} className="justify-self-end rounded bg-primary px-4 py-2 text-sm text-primary-foreground disabled:opacity-50" onClick={() => void save()}>{pending ? "Проверка…" : "Проверить и сохранить блок"}</button>
  </DialogContent></Dialog>;
}
