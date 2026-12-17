import { useEffect, useRef, useState, type CSSProperties } from "react";
import { FileCode2, FolderOpen, Hammer, Play, Redo2, RotateCcw, Save, Settings2, SkipForward, Square, Terminal, Undo2 } from "lucide-react";
import { cn } from "cn";
import { EXAMPLES, TEXT_LANGUAGES, type FbdModel, type LdModel, type PlcError, type PlcExample, type PlcLanguage, type PlcRunBody, type SfcModel } from "@/lib/plc";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { MiniInput } from "./controls";
import { FbdEditor } from "./fbd-editor";
import { InputsEditor } from "./inputs-editor";
import { LdEditor } from "./ld-editor";
import { SfcEditor } from "./sfc-editor";
import { TraceTable } from "./trace-table";
import { PlcSourceEditor } from "./plc-source-editor";
import { GraphicalDeclarationsEditor } from "./graphical-declarations-editor";
import { IdeMenu, IdeSplitter, IdeTool, MenuCommand, Messages, WatchTable, VariableWriter } from "./plc-ide-parts";
import { usePlcSession } from "./use-plc-session";
import { PlcGraphMonitor } from "./plc-graph-monitor";
import "../code/compiler-workspace.css";
import "./plc-ide.css";

const LANGUAGES: PlcLanguage[] = ["ST", "IL", "LD", "FBD", "SFC"];
const STORAGE = "asutp.plc.";
type OutputTab = "messages" | "input" | "trace" | "st";

function loadDraft(language: PlcLanguage): PlcExample {
  try {
    const data = JSON.parse(localStorage.getItem(STORAGE + language) ?? "null");
    if (data && Array.isArray(data.inputs) && typeof data.cycles === "number" && typeof data.cycleMs === "number" && (TEXT_LANGUAGES.includes(language) ? typeof data.source === "string" : data.model && Array.isArray(data.model.variables))) return data;
  } catch { /* Fall back to a working example. */ }
  return structuredClone(EXAMPLES[language]);
}

function nameOf(language: PlcLanguage, draft: PlcExample) {
  return (draft.source ?? draft.model?.declarations)?.match(/\bPROGRAM\s+([A-Za-z_]\w*)/i)?.[1] ?? `${language}_Program`;
}

export function PlcWorkbench() {
  const [language, setLanguage] = useState<PlcLanguage>("ST");
  const [drafts, setDrafts] = useState<Record<PlcLanguage, PlcExample>>(() => Object.fromEntries(LANGUAGES.map((l) => [l, loadDraft(l)])) as Record<PlcLanguage, PlcExample>);
  const [consoleWidth, setConsoleWidth] = useState(460);
  const [outputTab, setOutputTab] = useState<OutputTab>("messages");
  const [saved, setSaved] = useState("Черновик сохранён"), [help, setHelp] = useState(false);
  const [reveal, setReveal] = useState<{ line: number; col: number; nonce: number }>();
  const [follow, setFollow] = useState(true), [selectedCycle, setSelectedCycle] = useState(0);
  const fileInput = useRef<HTMLInputElement>(null), root = useRef<HTMLDivElement>(null);
  const focusedEditor = useRef<HTMLElement | null>(null);
  const draft = drafts[language], isText = TEXT_LANGUAGES.includes(language);
  const body: PlcRunBody = { language, ...(isText ? { source: draft.source } : { model: draft.model }), cycle_ms: draft.cycleMs, inputs: draft.inputs };
  const session = usePlcSession(body);
  const result = session.result ?? session.check;
  const symbols = result?.variables ?? [];
  const names = isText ? symbols.filter((v) => v.input).flatMap((v) => v.address ? [v.name, v.address] : [v.name]) : (draft.model?.variables ?? []).map((v) => v.name);
  const count = session.result?.rows?.length ?? 0;
  const firstCycle = Number(session.result?.rows?.[0]?.[0] ?? 0);
  const cycle = follow ? Math.max(0, count - 1) : Math.max(0, Math.min(selectedCycle - firstCycle, count - 1));
  const row = session.result?.rows?.[cycle];
  const values = Object.fromEntries((session.result?.columns ?? []).map((name, i) => [name.toLowerCase(), row?.[i]]));
  const programName = nameOf(language, draft);
  const errors = result?.errors ?? [];
  const errorCount = errors.length + (result?.runtime_error ? 1 : 0);
  const monitoring = outputTab === "trace" && count > 0;
  const graphMonitor = !isText && (monitoring || session.executing);
  const status = session.running ? "RUN" : session.pending ? "BUSY" : session.result ? "STOP" : "READY";

  const update = (patch: Partial<PlcExample>) => {
    const next = { ...draft, ...patch };
    setDrafts((data) => ({ ...data, [language]: next }));
    try { localStorage.setItem(STORAGE + language, JSON.stringify(next)); setSaved("Черновик сохранён"); }
    catch { setSaved("Не удалось сохранить черновик в браузере"); }
  };
  const selectLanguage = (next: PlcLanguage) => { if (session.pending) return; setLanguage(next); setFollow(true); setOutputTab("messages"); };
  const save = () => {
    try { for (const lang of LANGUAGES) localStorage.setItem(STORAGE + lang, JSON.stringify(drafts[lang])); setSaved("Все программы сохранены в браузере"); }
    catch { setSaved("Не удалось сохранить проект в браузере"); }
  };
  const build = () => { if (!session.pending) { setOutputTab("messages"); void session.build(); } };
  const start = () => { if (!session.pending) { setOutputTab("trace"); setFollow(true); void session.start(); } };
  const step = () => { if (!session.pending && !session.result?.runtime_error) { setOutputTab("trace"); setFollow(true); void session.step(); } };
  const revealError = (error: PlcError) => {
    if (isText || error.element_id === "declarations" && !result?.st) setReveal({ line: error.line, col: error.col, nonce: Date.now() });
    else { setOutputTab("st"); requestAnimationFrame(() => root.current?.querySelector(`[data-st-line="${error.line}"]`)?.scrollIntoView({ block: "nearest" })); }
  };

  useEffect(() => { if (session.result?.runtime_error || session.result?.ok === false || session.check?.ok === false || session.error) { setOutputTab("messages"); } }, [session.result, session.check, session.error]);

  const shortcut = useRef({ save, build, start, step, stop: session.stop });
  shortcut.current = { save, build, start, step, stop: session.stop };
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      const s = shortcut.current;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") { event.preventDefault(); s.save(); }
      else if (event.key === "F11") { event.preventDefault(); s.build(); }
      else if (event.shiftKey && event.key === "F8") { event.preventDefault(); s.stop(); }
      else if (event.key === "F5") { event.preventDefault(); if (event.ctrlKey || event.metaKey) s.step(); else s.start(); }
      else if ((event.ctrlKey || event.metaKey) && event.key === "Enter") { event.preventDefault(); s.start(); }
    };
    window.addEventListener("keydown", keydown);
    return () => window.removeEventListener("keydown", keydown);
  }, []);

  const download = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify({ format: "asutp-plc", version: 1, drafts }, null, 2)], { type: "application/json" }));
    const link = document.createElement("a"); link.href = url; link.download = "learning-project.plc.json"; link.click(); URL.revokeObjectURL(url);
  };
  const importProject = async (file?: File) => {
    if (!file) return;
    try {
      if (file.size > 2_000_000) throw new Error("Файл проекта больше 2 МБ");
      const data = JSON.parse(await file.text());
      if (data.format !== "asutp-plc" || data.version !== 1 || !LANGUAGES.every((lang) => {
        const d = data.drafts?.[lang];
        return d && Array.isArray(d.inputs) && Number.isInteger(d.cycles) && d.cycles >= 1 && d.cycles <= 500 && Number.isInteger(d.cycleMs) && d.cycleMs >= 1 && d.cycleMs <= 60_000 && (TEXT_LANGUAGES.includes(lang) ? typeof d.source === "string" : d.model && Array.isArray(d.model.variables));
      })) throw new Error("Нужен файл проекта .plc.json, сохранённый в этой среде");
      setDrafts(data.drafts); setSaved("Проект открыт. Сохраните его в браузере (Ctrl+S)");
    } catch (exc) { setSaved(exc instanceof Error ? exc.message : "Не удалось открыть файл проекта"); }
  };

  const stepDisabled = session.pending || !!session.result?.runtime_error;
  const editingDisabled = session.pending || graphMonitor;
  const editorAction = (action: "undo" | "redo", text?: string) => {
    if (editingDisabled) return;
    if (isText || focusedEditor.current?.dataset.editorLabel === `Объявления ${language}`) {
      const host = focusedEditor.current?.isConnected ? focusedEditor.current : root.current?.querySelector<HTMLElement>(`[data-editor-label="Программа на ${language}"]`);
      if (text !== undefined) host?.dispatchEvent(new CustomEvent("plc-insert", { detail: text }));
      else {
        const editor = host?.querySelector<HTMLElement>(".cm-content");
        editor?.focus(); editor?.dispatchEvent(new KeyboardEvent("keydown", { key: action === "undo" ? "z" : "y", code: action === "undo" ? "KeyZ" : "KeyY", ctrlKey: true, bubbles: true, cancelable: true }));
      }
    } else root.current?.querySelector<HTMLButtonElement>(`[aria-label="${action === "undo" ? "Отменить (Ctrl+Z)" : "Повторить (Ctrl+Y)"}"]`)?.click();
  };
  const graphCommand = (selector: string) => { focusedEditor.current = null; root.current?.querySelector<HTMLButtonElement>(selector)?.click(); };
  const ldCommand = (name: string) => graphCommand(`[data-testid="ld-editor"] button[aria-label="${name}"]`);
  const surface = <div className="plc-program-surface">
    {isText ? <PlcSourceEditor key={language} source={draft.source ?? ""} language={language as "ST" | "IL"} onChange={(source) => update({ source })} errors={errors} reveal={reveal} readOnly={session.executing} /> : <div className="plc-graph-editor">
      <section className="plc-declarations" aria-label="Объявления переменных"><div className="plc-pane-title">Объявления <span>VAR</span></div><GraphicalDeclarationsEditor language={language as "LD" | "FBD" | "SFC"} model={draft.model!} onChange={(model) => update({ model })} errors={!result?.st ? errors.filter((error) => error.element_id === "declarations") : []} reveal={!result?.st ? reveal : undefined} readOnly={session.pending} /></section>
      <section className="plc-implementation" aria-label="Реализация программы"><div className="plc-pane-title">Реализация <span>{language}</span></div><div className="plc-implementation-content">
        {language === "FBD" ? <>{graphMonitor && <PlcGraphMonitor language={language} model={draft.model!} values={values} />}<div hidden={graphMonitor}><FbdEditor value={draft.model as FbdModel} onChange={(model) => update({ model })} showVariables={false} /></div></> : graphMonitor ? <PlcGraphMonitor language={language} model={draft.model!} values={values} /> : language === "LD" ? <LdEditor value={draft.model as LdModel} onChange={(model) => update({ model })} showVariables={false} /> : <SfcEditor value={draft.model as SfcModel} onChange={(model) => update({ model })} showVariables={false} />}
      </div></section>
    </div>}
  </div>;


  return (
    <div className="compiler-frame plc-ide" ref={root} data-testid="plc-workbench" data-online={graphMonitor}
      onFocusCapture={(event) => {
        const host = (event.target as Element).closest<HTMLElement>("[data-editor-label]");
        if (host) focusedEditor.current = host;
        else if ((event.target as Element).closest('[data-testid="ld-editor"], [data-testid="fbd-editor"], [data-testid="sfc-editor"]')) focusedEditor.current = null;
      }}
      style={{ "--plc-console-width": `${consoleWidth}px` } as CSSProperties}>
      <div className="compiler-toolbar plc-toolbar" role="toolbar" aria-label="Команды проекта">
        <div className="plc-language-tabs" role="tablist" aria-label="Язык МЭК 61131-3">
          {LANGUAGES.map((lang) => (
            <button key={lang} role="tab" aria-selected={lang === language} disabled={session.pending}
              className={lang === language ? "is-active" : ""} onClick={() => selectLanguage(lang)}>
              {lang}
            </button>
          ))}
        </div>
        <button type="button" className="compiler-run" aria-label="Запустить симуляцию"
          title="Пуск (F5)" onClick={start} disabled={session.pending}>
          Пуск <Play size={15} aria-hidden />
        </button>
        <IdeTool label="Остановить симуляцию" shortcut="Shift+F8" onClick={session.stop} disabled={!session.running}><Square className="plc-stop-icon" /></IdeTool>
        <IdeTool label="Один цикл" shortcut="Ctrl+F5" onClick={step} disabled={stepDisabled}><SkipForward /></IdeTool>
        <IdeTool label="Сбросить симуляцию" onClick={session.reset} disabled={!session.result || session.pending}><RotateCcw /></IdeTool>
        <div className="plc-toolbar-actions">
          <IdeTool label="Собрать проект" shortcut="F11" onClick={build} disabled={session.pending}><Hammer /></IdeTool>
          <IdeTool label="Открыть проект" onClick={() => fileInput.current?.click()} disabled={session.pending}><FolderOpen /></IdeTool>
          <IdeTool label="Сохранить проект" shortcut="Ctrl+S" onClick={save}><Save /></IdeTool>
          <IdeTool label="Конфигурация задачи" onClick={() => setOutputTab("input")} active={outputTab === "input"}><Settings2 /></IdeTool>
        </div>
      </div>
      <input ref={fileInput} type="file" accept=".json,.plc.json" className="sr-only" aria-label="Файл проекта" onChange={(event) => { void importProject(event.target.files?.[0]); event.target.value = ""; }} />

      <div className="compiler-grid plc-workspace">
        <section className="compiler-editor plc-editor-area" aria-label="Редактор ПЛК">
          <div className="compiler-filebar plc-filebar">
            <span title={programName}><FileCode2 size={15} aria-hidden />{programName}.{language.toLowerCase()}</span>
            <div className="plc-menubar" aria-label="Команды редактора">
              <IdeMenu label="Файл"><MenuCommand onClick={() => fileInput.current?.click()} disabled={session.pending}>Открыть проект…</MenuCommand><MenuCommand onClick={save} shortcut="Ctrl+S">Сохранить в браузере</MenuCommand><MenuCommand onClick={download}>Скачать проект…</MenuCommand></IdeMenu>
              <IdeMenu label="Правка"><MenuCommand onClick={() => editorAction("undo")} disabled={editingDisabled} shortcut="Ctrl+Z">Отменить</MenuCommand><MenuCommand onClick={() => editorAction("redo")} disabled={editingDisabled} shortcut="Ctrl+Y">Повторить</MenuCommand></IdeMenu>
              <IdeMenu label="Вставка">{isText ? <><MenuCommand disabled={editingDisabled} onClick={() => editorAction("undo", language === "ST" ? "IF TRUE THEN\n    \nEND_IF;\n" : "LD TRUE\nST \n")}>{language === "ST" ? "Условие IF…END_IF" : "Инструкции LD / ST"}</MenuCommand><MenuCommand disabled={editingDisabled} onClick={() => editorAction("undo", "(* Комментарий *)")}>Комментарий</MenuCommand></> : language === "LD" ? <><MenuCommand disabled={editingDisabled} onClick={() => ldCommand("Добавить сеть (Shift+T)")}>Сеть</MenuCommand><MenuCommand disabled={editingDisabled} onClick={() => ldCommand("Вставить контакт: Нормально открытый")} shortcut="Ctrl+O">Нормально открытый контакт</MenuCommand><MenuCommand disabled={editingDisabled} onClick={() => ldCommand("Параллельная ветвь (Ctrl+R)")} shortcut="Ctrl+R">Параллельная ветвь</MenuCommand><MenuCommand disabled={editingDisabled} onClick={() => ldCommand("Добавить катушку (Ctrl+L)")} shortcut="Ctrl+L">Катушка</MenuCommand></> : language === "FBD" ? <MenuCommand disabled={editingDisabled} onClick={() => graphCommand("[data-add-network]")}>Сеть FBD</MenuCommand> : <MenuCommand disabled={editingDisabled} onClick={() => graphCommand("[data-add-step]")}>Шаг SFC</MenuCommand>}</IdeMenu>
              <button className="plc-menu-help" onClick={() => setHelp(true)}>Справка</button>
              <IdeTool label="Отменить изменение" shortcut="Ctrl+Z" onClick={() => editorAction("undo")} disabled={editingDisabled}><Undo2 /></IdeTool>
              <IdeTool label="Повторить изменение" shortcut="Ctrl+Y" onClick={() => editorAction("redo")} disabled={editingDisabled}><Redo2 /></IdeTool>
            </div>
          </div>
          {graphMonitor && !session.pending && (
            <div className="plc-monitor-controls">
              <button type="button" className="plc-edit-mode" onClick={() => setOutputTab("messages")}>К редактированию</button>
            </div>
          )}
          {surface}
        </section>
        <IdeSplitter orientation="vertical" label="Ширина консоли" value={consoleWidth}
          min={310} max={680} reverse onChange={setConsoleWidth} />
        <section className="compiler-io plc-output" aria-label="Ввод и результаты"
          data-testid={result ? "plc-result" : undefined}>
          <div className="compiler-tabstrip plc-output-tabs" role="tablist" aria-label="Панели результатов">
            <button role="tab" aria-selected={outputTab === "messages"} onClick={() => setOutputTab("messages")}>
              Консоль {errorCount > 0 && <span className="has-errors">{errorCount}</span>}
            </button>
            <button role="tab" aria-selected={outputTab === "input"} onClick={() => setOutputTab("input")}>Ввод</button>
            <button role="tab" aria-selected={outputTab === "trace"} onClick={() => setOutputTab("trace")}>Трассировка</button>
            {!isText && <button role="tab" aria-selected={outputTab === "st"} onClick={() => setOutputTab("st")} disabled={!result?.st}>ST</button>}
          </div>
          {outputTab === "input" ? <section className="plc-task-config" aria-label="Параметры симуляции"><div className="plc-task-heading"><Settings2 size={22} /><div><h3>Циклическая задача</h3></div></div>
          <fieldset disabled={session.pending}><legend>Параметры задачи</legend><label>Интервал, мс<MiniInput type="number" aria-label="Время цикла, мс" min={1} max={60000} value={draft.cycleMs} onChange={(event) => update({ cycleMs: Math.max(1, Math.min(60000, Number(event.target.value))) })} /></label><InputsEditor value={draft.inputs} onChange={(inputs) => update({ inputs })} names={names} compact /></fieldset><VariableWriter symbols={symbols} onWrite={session.write} disabled={!session.canWrite} notice={session.writeNotice} />
            </section> : (
            <div className="plc-output-content">
              {outputTab === "messages" && (!result && !session.pending && !session.error
                ? <div className="compiler-empty"><Terminal size={28} aria-hidden /><p>Нажмите «Пуск», чтобы увидеть результат</p></div>
                : <Messages result={result} error={session.error} pending={session.pending} built={session.executing} onReveal={revealError} />)}
              {outputTab === "trace" && <div className="plc-trace-panel"><div className="plc-trace-toolbar"><span>{count ? `Цикл ${row?.[0]} · ${row?.[1]}` : "Нет завершённых циклов"}</span>{count > 0 && <label>Просмотр цикла <input type="range" aria-label="Просмотр цикла" min={firstCycle} max={firstCycle + count - 1} value={firstCycle + cycle} onChange={(event) => { setSelectedCycle(Number(event.target.value)); setFollow(false); }} /></label>}<button onClick={() => setFollow(true)} disabled={!count} className={follow ? "is-active" : ""}>Последний цикл</button></div><TraceTable columns={session.result?.columns ?? []} rows={session.result?.rows ?? []} selectedRow={cycle} onSelectRow={(index) => { setSelectedCycle(firstCycle + index); setFollow(false); }} /><VariableWriter symbols={symbols} onWrite={session.write} disabled={!session.canWrite} notice={session.writeNotice} />{monitoring && <WatchTable result={session.result} cycle={cycle} symbols={symbols} />}</div>}
              {outputTab === "st" && <pre className="plc-generated-st" data-testid="generated-st">{result?.st?.split("\n").map((line, i) => <div key={i} data-st-line={i + 1} className={cn((errors.some((e) => e.line === i + 1) || result.runtime_error?.line === i + 1) && "is-error")}><span>{i + 1}</span><code>{line || " "}</code></div>)}</pre>}
            </div>
          )}
        </section>
      </div>
      <footer className="plc-statusbar" role="status">
        <span className={cn("plc-status-dot", session.running && "is-online")} />
        <strong>{status}</strong>
        <span>{session.pending ? "Выполняется…" : saved}</span>
        <span className="plc-status-spacer" />
        <span>{session.totalCycles > 0 ? `${session.totalCycles} циклов · в трассе ${count}` : `${draft.cycleMs} мс / цикл`}</span>
        <span>{language}</span>
      </footer>
    <Dialog open={help} onOpenChange={setHelp}><DialogContent className="sm:max-w-lg"><DialogHeader><DialogTitle>Работа в среде ПЛК</DialogTitle><DialogDescription>Редактирование → сборка → симуляция → наблюдение.</DialogDescription></DialogHeader><ol className="grid list-decimal gap-3 pl-5 text-sm"><li>Выберите язык на верхней панели. Объявления находятся над реализацией.</li><li>Нажмите «Собрать» (F11). Щёлкните сообщение об ошибке для перехода к исходнику.</li><li>«Пуск» и «Один цикл» автоматически проверяют программу перед первым запуском.</li><li>Пуск — F5, остановка на границе цикла — Shift+F8, один цикл — Ctrl+F5.</li><li>Изучите значения в «Наблюдении» и выберите цикл в трассировке. Параметры задачи находятся на вкладке «Ввод».</li></ol><p className="text-xs text-muted-foreground">Используется виртуальное время. Проекты сохраняются в браузере или файле .plc.json; формат .pro CODESYS не поддерживается.</p></DialogContent></Dialog>
    </div>
  );
}
