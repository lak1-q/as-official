import { python } from "@codemirror/lang-python";
import { oneDark } from "@codemirror/theme-one-dark";
import { EditorView } from "@codemirror/view";
import CodeMirror from "@uiw/react-codemirror";
import { cn } from "cn";
import { useEffect, useState } from "react";

const extensions = [python(), EditorView.lineWrapping];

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
};

/** Редактор Python-кода (CodeMirror): подсветка, отступы, автодополнение скобок. */
export function CodeEditor({ value, onChange, readOnly = false, minHeight = "8rem", label, className }: Props) {
  const dark = useDarkMode();
  return (
    <div className={cn("overflow-hidden rounded-xl border text-sm", className)} data-testid="code-editor">
      <CodeMirror
        value={value}
        onChange={onChange}
        readOnly={readOnly}
        editable={!readOnly}
        extensions={extensions}
        theme={dark ? oneDark : "light"}
        minHeight={minHeight}
        aria-label={label}
        basicSetup={{ foldGutter: false, highlightActiveLine: !readOnly, highlightActiveLineGutter: !readOnly }}
      />
    </div>
  );
}
