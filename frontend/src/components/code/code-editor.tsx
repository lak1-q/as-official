import { python } from "@codemirror/lang-python";
import { StreamLanguage } from "@codemirror/language";
import { pascal } from "@codemirror/legacy-modes/mode/pascal";
import { oneDark } from "@codemirror/theme-one-dark";
import { EditorView } from "@codemirror/view";
import CodeMirror from "@uiw/react-codemirror";
import { cn } from "cn";
import { useEffect, useState } from "react";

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
};

/** Редактор кода (CodeMirror): подсветка, отступы, автодополнение скобок. */
export function CodeEditor({ value, onChange, readOnly = false, minHeight = "8rem", label, className, language = "python" }: Props) {
  const dark = useDarkMode();
  return (
    <div className={cn("overflow-hidden rounded-xl border text-sm", className)} data-testid="code-editor">
      <CodeMirror
        value={value}
        onChange={onChange}
        readOnly={readOnly}
        editable={!readOnly}
        extensions={EXTENSIONS[language]}
        theme={dark ? oneDark : "light"}
        minHeight={minHeight}
        aria-label={label}
        basicSetup={{ foldGutter: false, highlightActiveLine: !readOnly, highlightActiveLineGutter: !readOnly }}
      />
    </div>
  );
}
