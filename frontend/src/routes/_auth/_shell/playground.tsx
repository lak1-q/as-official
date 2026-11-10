import { createFileRoute } from "@tanstack/react-router";
import { Code2, FileCode2, Play, Terminal } from "lucide-react";
import { useState } from "react";
import { CodeEditor } from "@/components/code/code-editor";
import { RunOutput } from "@/components/code/run-output";
import { PlcWorkbench } from "@/components/plc/plc-workbench";
import { ErrorMessage } from "@/components/page-state";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { errorText } from "@/lib/api";
import { useRunCode } from "@/lib/code";
import "@/components/code/compiler-workspace.css";

/** Песочница: Python и программы ПЛК на языках МЭК 61131-3; всё выполняется на сервере в изолированной среде. */
export const Route = createFileRoute("/_auth/_shell/playground")({
  component: PlaygroundPage,
});

const DRAFT_KEY = "asutp.playground";
const EXAMPLE = 'name = input("Как вас зовут? ")\nprint(f"Привет, {name}!")\n\nfor i in range(1, 4):\n    print(i, "×", i, "=", i * i)\n';

function loadDraft(): string {
  try {
    return localStorage.getItem(DRAFT_KEY) ?? EXAMPLE;
  } catch {
    return EXAMPLE;
  }
}

function PlaygroundPage() {
  const [code, setCode] = useState(loadDraft);
  const [stdin, setStdin] = useState("Аня");
  const [panel, setPanel] = useState<"console" | "input">("console");
  const run = useRunCode();
  const start = () => {
    if (run.isPending || !code.trim()) return;
    setPanel("console");
    run.mutate({ code, stdin });
  };

  // Черновик переживает перезагрузку страницы.
  const update = (value: string) => {
    setCode(value);
    try {
      localStorage.setItem(DRAFT_KEY, value);
    } catch {
      /* хранилище недоступно — просто не сохраняем */
    }
  };

  return (
    <div className="compiler-page" data-testid="playground">
      <Tabs defaultValue="plc">
        <header className="compiler-page-header">
          <h1><Code2 size={20} aria-hidden /> Песочница</h1>
          <TabsList>
            <TabsTrigger value="python">Python</TabsTrigger>
            <TabsTrigger value="plc">ПЛК · МЭК 61131-3</TabsTrigger>
          </TabsList>
        </header>

        <TabsContent value="python" className="min-w-0">
          <div className="compiler-frame compiler-python" onKeyDown={(event) => {
            if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
              event.preventDefault();
              start();
            }
          }}>
            <div className="compiler-toolbar">
              <span className="compiler-language">Python</span>
              <button type="button" className="compiler-run" onClick={start} disabled={run.isPending || !code.trim()} title="Ctrl+Enter">
                {run.isPending ? "Выполняется…" : "Пуск"} <Play size={15} aria-hidden />
              </button>
            </div>
            <div className="compiler-grid">
              <section className="compiler-editor" aria-label="Редактор Python">
                <div className="compiler-filebar"><span><FileCode2 size={15} aria-hidden /> main.py</span></div>
                <div className="compiler-python-source">
                  <CodeEditor value={code} onChange={update} label="Код" minHeight="18rem" />
                </div>
              </section>
              <section className="compiler-io" aria-label="Ввод и вывод Python">
                <Tabs value={panel} onValueChange={(value) => setPanel(value as "console" | "input")} className="compiler-io-tabs">
                  <TabsList className="compiler-tabstrip" aria-label="Ввод и вывод">
                    <TabsTrigger value="console">Консоль</TabsTrigger>
                    <TabsTrigger value="input">Ввод</TabsTrigger>
                  </TabsList>
                  <TabsContent value="console" className="compiler-console">
                    {run.isPending ? <div className="compiler-empty" role="status">Выполняется…</div>
                      : run.isError ? <ErrorMessage>{errorText(run.error, "Не удалось запустить код")}</ErrorMessage>
                      : run.data ? <RunOutput result={run.data} />
                      : <div className="compiler-empty"><Terminal size={28} aria-hidden /><p>Нажмите «Пуск», чтобы увидеть результат</p></div>}
                  </TabsContent>
                  <TabsContent value="input" className="compiler-stdin">
                    <Label htmlFor="playground-stdin">Стандартный ввод (stdin)</Label>
                    <Textarea id="playground-stdin" value={stdin} onChange={(event) => setStdin(event.target.value)} />
                  </TabsContent>
                </Tabs>
              </section>
            </div>
          </div>
        </TabsContent>

        <TabsContent value="plc" className="min-w-0">
          <PlcWorkbench />
        </TabsContent>
      </Tabs>
    </div>
  );
}
