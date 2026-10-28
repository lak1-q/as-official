import { cn } from "cn";
import { CircleAlert, Play, RotateCcw } from "lucide-react";
import { useState } from "react";
import { CodeEditor } from "@/components/code/code-editor";
import { ErrorMessage } from "@/components/page-state";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { errorText } from "@/lib/api";
import {
  EXAMPLES,
  LANGUAGE_INFO,
  TEXT_LANGUAGES,
  usePlcRun,
  type FbdModel,
  type LdModel,
  type PlcExample,
  type PlcInput,
  type PlcLanguage,
  type PlcResult,
  type SfcModel,
} from "@/lib/plc";
import { MiniInput } from "./controls";
import { FbdEditor } from "./fbd-editor";
import { InputsEditor } from "./inputs-editor";
import { LdEditor } from "./ld-editor";
import { SfcEditor } from "./sfc-editor";
import { TraceTable } from "./trace-table";

const LANGUAGES: PlcLanguage[] = ["ST", "IL", "LD", "FBD", "SFC"];
const STORAGE = "asutp.plc.";

/** Черновик языка из браузера или пример. */
function loadDraft(language: PlcLanguage): PlcExample {
  try {
    const saved = localStorage.getItem(STORAGE + language);
    if (saved) return JSON.parse(saved) as PlcExample;
  } catch {
    /* хранилище недоступно или черновик повреждён — берём пример */
  }
  return structuredClone(EXAMPLES[language]);
}

function saveDraft(language: PlcLanguage, draft: PlcExample) {
  try {
    localStorage.setItem(STORAGE + language, JSON.stringify(draft));
  } catch {
    /* не сохраняем — не страшно */
  }
}

/** Имена переменных из текста ST/IL — для подсказок во входах. */
function declaredNames(source: string): string[] {
  const names: string[] = [];
  for (const m of source.matchAll(/^\s*([A-Za-z_]\w*(?:\s*,\s*[A-Za-z_]\w*)*)\s*(?:AT\s+%\S+\s*)?:\s*[A-Za-z]/gim)) {
    names.push(...m[1].split(",").map((n) => n.trim()));
  }
  return names;
}

export function PlcWorkbench() {
  const [language, setLanguage] = useState<PlcLanguage>("ST");
  const [drafts, setDrafts] = useState<Record<PlcLanguage, PlcExample>>(
    () => Object.fromEntries(LANGUAGES.map((l) => [l, loadDraft(l)])) as Record<PlcLanguage, PlcExample>,
  );
  const run = usePlcRun();
  const draft = drafts[language];
  const isText = TEXT_LANGUAGES.includes(language);

  const update = (patch: Partial<PlcExample>) => {
    const next = { ...draft, ...patch };
    setDrafts((d) => ({ ...d, [language]: next }));
    saveDraft(language, next);
  };

  const names = isText ? declaredNames(draft.source ?? "") : (draft.model?.variables ?? []).map((v) => v.name);

  const start = () =>
    run.mutate({
      language,
      ...(isText ? { source: draft.source } : { model: draft.model }),
      cycles: draft.cycles,
      cycle_ms: draft.cycleMs,
      inputs: draft.inputs,
    });

  return (
    <div className="grid gap-4" data-testid="plc-workbench">
      <div className="flex flex-wrap gap-1 rounded-lg bg-muted p-1" role="tablist" aria-label="Язык МЭК 61131-3">
        {LANGUAGES.map((l) => (
          <button
            key={l}
            role="tab"
            aria-selected={l === language}
            onClick={() => {
              setLanguage(l);
              run.reset();
            }}
            className={cn(
              "flex-1 rounded-md px-3 py-1.5 text-sm font-semibold text-muted-foreground transition-colors hover:text-foreground",
              l === language && "bg-background text-foreground shadow-sm",
            )}
          >
            {l}
          </button>
        ))}
      </div>
      <div>
        <div className="font-semibold">{LANGUAGE_INFO[language].title}</div>
        <p className="text-sm text-muted-foreground">{LANGUAGE_INFO[language].hint}</p>
      </div>

      {isText ? (
        <CodeEditor
          value={draft.source ?? ""}
          onChange={(source) => update({ source })}
          language={language === "ST" ? "st" : "plain"}
          label={`Программа на ${language}`}
          minHeight="18rem"
        />
      ) : language === "LD" ? (
        <LdEditor value={draft.model as LdModel} onChange={(model) => update({ model })} />
      ) : language === "FBD" ? (
        <FbdEditor value={draft.model as FbdModel} onChange={(model) => update({ model })} />
      ) : (
        <SfcEditor value={draft.model as SfcModel} onChange={(model) => update({ model })} />
      )}

      <div className="grid gap-4 rounded-xl border p-3">
        <div className="flex flex-wrap items-end gap-3">
          <div className="grid gap-1">
            <Label htmlFor="plc-cycles">Циклов</Label>
            <MiniInput id="plc-cycles" type="number" min={1} max={500} className="w-24" value={draft.cycles} onChange={(e) => update({ cycles: Number(e.target.value) })} />
          </div>
          <div className="grid gap-1">
            <Label htmlFor="plc-cycle-ms">Время цикла, мс</Label>
            <MiniInput id="plc-cycle-ms" type="number" min={1} className="w-28" value={draft.cycleMs} onChange={(e) => update({ cycleMs: Number(e.target.value) })} />
          </div>
        </div>
        <InputsEditor value={draft.inputs} onChange={(inputs: PlcInput[]) => update({ inputs })} names={names} />
      </div>

      <div className="flex flex-wrap gap-2">
        <Button onClick={start} disabled={run.isPending}>
          <Play aria-hidden />
          {run.isPending ? "Симуляция…" : "Запустить симуляцию"}
        </Button>
        <Button
          variant="ghost"
          onClick={() => {
            update(structuredClone(EXAMPLES[language]));
            run.reset();
          }}
        >
          <RotateCcw aria-hidden />
          Пример
        </Button>
      </div>

      {run.isError && <ErrorMessage>{errorText(run.error, "Не удалось выполнить программу")}</ErrorMessage>}
      {run.data && <PlcOutput result={run.data} />}
    </div>
  );
}

function PlcOutput({ result }: { result: PlcResult }) {
  const errorLine = result.errors[0]?.line || result.runtime_error?.line || 0;
  return (
    <div className="grid gap-3" data-testid="plc-result">
      {result.errors.map((e, i) => (
        <ErrorMessage key={i}>
          {e.line > 0 && <strong>Строка {e.line}{e.col ? `, столбец ${e.col}` : ""}{e.where ? ` (${e.where})` : ""}: </strong>}
          {e.message}
        </ErrorMessage>
      ))}
      {result.runtime_error && (
        <ErrorMessage>
          <strong>
            Ошибка выполнения{result.runtime_error.cycle !== null ? ` в цикле ${result.runtime_error.cycle}` : ""}
            {result.runtime_error.line ? `, строка ${result.runtime_error.line}` : ""}
            {result.runtime_error.where ? ` (${result.runtime_error.where})` : ""}:{" "}
          </strong>
          {result.runtime_error.message}
        </ErrorMessage>
      )}
      {result.ok && result.columns && (
        <>
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            Симуляция: {result.rows?.length ?? 0} циклов за {result.duration_ms} мс
          </div>
          <TraceTable columns={result.columns} rows={result.rows ?? []} />
        </>
      )}
      {result.st && (
        <details className="rounded-xl border p-3" open={!result.ok}>
          <summary className="cursor-pointer text-sm font-semibold">Сгенерированный ST</summary>
          <pre className="mt-2 overflow-x-auto font-mono text-xs leading-5" data-testid="generated-st">
            {result.st.split("\n").map((line, i) => (
              <div key={i} className={cn("flex gap-3", i + 1 === errorLine && "bg-destructive/15 text-destructive")}>
                <span className="w-6 shrink-0 text-right text-muted-foreground select-none">{i + 1}</span>
                <span className="whitespace-pre">{line}</span>
                {i + 1 === errorLine && <CircleAlert className="size-3.5 shrink-0 self-center" aria-hidden />}
              </div>
            ))}
          </pre>
        </details>
      )}
    </div>
  );
}
