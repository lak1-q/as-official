import { python } from "@codemirror/lang-python";
import { StreamLanguage } from "@codemirror/language";
import { pascal } from "@codemirror/legacy-modes/mode/pascal";
import { oneDark } from "@codemirror/theme-one-dark";
import { EditorView, Decoration, lineNumbers } from "@codemirror/view";
import { StateEffect, StateField } from "@codemirror/state";
import CodeMirror from "@uiw/react-codemirror";
import { cn } from "cn";
import { useEffect, useState } from "react";

type EditorError = { line: number; col: number; end_line?: number; end_col?: number; message: string };
const EMPTY_ERRORS: EditorError[] = [];
const setErrors = StateEffect.define<EditorError[]>();
const errorMarks = StateField.define({
  create: () => Decoration.none,
  update(value, transaction) {
    for (const effect of transaction.effects) {
      if (!effect.is(setErrors)) continue;
      const ranges = effect.value.filter((e) => e.line > 0 && e.line <= transaction.state.doc.lines).flatMap((e) => {
        const line = transaction.state.doc.line(e.line);
        const end = transaction.state.doc.line(Math.min(transaction.state.doc.lines, Math.max(e.line, e.end_line ?? e.line)));
        const from = Math.min(line.to, line.from + Math.max(0, e.col - 1));
        const to = Math.min(end.to, end.from + Math.max(0, (e.end_col ?? e.col + 1) - 1));
        return to > from ? [Decoration.mark({ class: "underline decoration-destructive decoration-wavy", attributes: { title: e.message } }).range(from, to)] : [];
      });
      return Decoration.set(ranges, true);
    }
    return value.map(transaction.changes);
  },
  provide: (field) => EditorView.decorations.from(field),
});

/** Подсветка: Python; ST похож на Паскаль — берём его режим; IL — без подсветки. */
const EXTENSIONS = {
  python: [python(), EditorView.lineWrapping],
  st: [StreamLanguage.define(pascal), EditorView.lineWrapping],
  plain: [EditorView.lineWrapping],
};

/** Тёмная тема редактора следует за темой приложения (класс .dark на <html>). */
function useDarkMode(): boolean {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains("dark"));
  useEffect(() => {
    const observer = new MutationObserver(() => setDark(document.documentElement.classList.contains("dark")));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => observer.disconnect();
  }, []);
  return dark;
}

type Props = {
  value: string;
  onChange?: (value: string) => void;
  readOnly?: boolean;
  minHeight?: string;
  label: string;
  className?: string;
  language?: keyof typeof EXTENSIONS;
  errors?: EditorError[];
  reveal?: { line: number; col: number; nonce: number };
  lineOffset?: number;
};

/** Редактор кода (CodeMirror): подсветка, отступы, автодополнение скобок. */
export function CodeEditor({ value, onChange, readOnly = false, minHeight = "8rem", label, className, language = "python", errors = EMPTY_ERRORS, reveal, lineOffset = 0 }: Props) {
  const dark = useDarkMode();
  const [view, setView] = useState<EditorView>();
  useEffect(() => {
    view?.dispatch({ effects: setErrors.of(errors) });
  }, [view, errors]);
  useEffect(() => {
    if (!view || !reveal) return;
    const line = view.state.doc.line(Math.max(1, Math.min(view.state.doc.lines, reveal.line)));
    const anchor = Math.min(line.to, line.from + Math.max(0, reveal.col - 1));
    view.dispatch({ selection: { anchor }, effects: EditorView.scrollIntoView(anchor, { y: "center" }) });
    view.focus();
  }, [view, reveal]);
  useEffect(() => {
    if (!view) return;
    const insert = (event: Event) => {
      if (readOnly) return;
      const text = (event as CustomEvent<string>).detail;
      const { from, to } = view.state.selection.main;
      view.dispatch({ changes: { from, to, insert: text }, selection: { anchor: from + text.length }, scrollIntoView: true });
      view.focus();
    };
    const host = view.dom.closest("[data-editor-label]");
    host?.addEventListener("plc-insert", insert);
    return () => host?.removeEventListener("plc-insert", insert);
  }, [view, readOnly]);
  return (
    <div className={cn("overflow-hidden rounded-xl border text-sm", className)} data-testid="code-editor" data-editor-label={label}>
      <CodeMirror
        value={value}
        onChange={onChange}
        readOnly={readOnly}
        editable={!readOnly}
        extensions={[...EXTENSIONS[language], errorMarks, lineNumbers({ formatNumber: (n) => String(n + lineOffset) })]}
        onCreateEditor={setView}
        theme={dark ? oneDark : "light"}
        minHeight={minHeight}
        aria-label={label}
        basicSetup={{ foldGutter: false, highlightActiveLine: !readOnly, highlightActiveLineGutter: !readOnly }}
      />
    </div>
  );
}
