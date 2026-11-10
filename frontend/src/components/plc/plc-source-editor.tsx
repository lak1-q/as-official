import { useEffect, useRef, useState } from "react";
import { CodeEditor } from "@/components/code/code-editor";
import type { PlcError } from "@/lib/plc";

function splitSource(source: string) {
  const program = [...source.matchAll(/\bPROGRAM\s+[A-Za-z_]\w*/gi)].at(-1);
  const offset = program?.index ?? 0;
  const declaration = [...source.slice(offset).matchAll(/\bEND_VAR\b/gi)].at(-1);
  let end = declaration ? offset + declaration.index + declaration[0].length : source.indexOf("\n", offset);
  if (end < 0) end = source.length;
  const remainder = source.slice(end).replace(/^\r?\n/, "");
  const ending = remainder.match(/\r?\n?END_PROGRAM\s*;?\s*$/i)?.[0] ?? "";
  return { declarations: source.slice(0, end), implementation: ending ? remainder.slice(0, -ending.length) : remainder, ending };
}

export function PlcSourceEditor({ source, language, onChange, errors = [], reveal, readOnly = false }: {
  source: string; language: "ST" | "IL"; onChange: (source: string) => void; errors?: PlcError[]; reveal?: { line: number; col: number; nonce: number }; readOnly?: boolean;
}) {
  const [parts, setParts] = useState(() => splitSource(source));
  const lastSource = useRef(source);
  useEffect(() => {
    if (source !== lastSource.current) {
      lastSource.current = source;
      setParts(splitSource(source));
    }
  }, [source]);
  const update = (patch: Partial<typeof parts>) => {
    const next = { ...parts, ...patch };
    setParts(next);
    lastSource.current = `${next.declarations}\n${next.implementation}${next.ending}`;
    onChange(lastSource.current);
  };
  const offset = parts.declarations.split("\n").length;
  const bodyErrors = errors.filter((error) => error.line > offset).map((error) => ({ ...error, line: error.line - offset, end_line: error.end_line ? error.end_line - offset : undefined }));
  return <div className="grid min-w-0 gap-4" data-testid="plc-source-editor">
    <section className="min-w-0 overflow-hidden rounded-xl border bg-card" aria-label="Объявления переменных">
      <div className="flex items-center justify-between border-b bg-muted/40 px-4 py-2"><h3 className="text-sm font-semibold">Объявления</h3><span className="font-mono text-xs text-muted-foreground">VAR</span></div>
      <div className="max-h-52 overflow-auto [&_[data-testid=code-editor]]:rounded-none [&_[data-testid=code-editor]]:border-0">
        <CodeEditor value={parts.declarations} onChange={(declarations) => update({ declarations })} language="st" label={`Объявления ${language}`} minHeight="6rem" errors={errors.filter((error) => error.line <= offset)} reveal={reveal && reveal.line <= offset ? reveal : undefined} readOnly={readOnly} />
      </div>
    </section>
    <section className="min-w-0 overflow-hidden rounded-xl border bg-card" aria-label="Реализация программы">
      <div className="flex items-center justify-between border-b bg-muted/40 px-4 py-2"><h3 className="text-sm font-semibold">Программа</h3><span className="font-mono text-xs text-muted-foreground">{language}</span></div>
      <div className="max-h-[28rem] overflow-auto [&_[data-testid=code-editor]]:rounded-none [&_[data-testid=code-editor]]:border-0">
        <CodeEditor value={parts.implementation} onChange={(implementation) => update({ implementation })} language={language === "ST" ? "st" : "plain"} label={`Программа на ${language}`} minHeight="14rem" errors={bodyErrors} lineOffset={offset} reveal={reveal && reveal.line > offset ? { ...reveal, line: reveal.line - offset } : undefined} readOnly={readOnly} />
      </div>
    </section>
  </div>;
}
