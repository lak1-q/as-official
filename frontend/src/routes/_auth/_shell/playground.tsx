import { createFileRoute } from "@tanstack/react-router";
import { Play } from "lucide-react";
import { useState } from "react";
import { CodeEditor } from "@/components/code/code-editor";
import { RunOutput } from "@/components/code/run-output";
import { PlcWorkbench } from "@/components/plc/plc-workbench";
import { ErrorMessage } from "@/components/page-state";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { errorText } from "@/lib/api";
import { useRunCode } from "@/lib/code";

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
  const run = useRunCode();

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
    <div className="grid gap-4" data-testid="playground">
      <div>
        <h1 className="text-2xl font-semibold">Песочница</h1>
        <p className="text-muted-foreground">
          Код выполняется на сервере в изолированной среде: без интернета и доступа к файлам сервера, до 5 секунд на запуск.
        </p>
      </div>

      <Tabs defaultValue="python">
        <TabsList className="w-full">
          <TabsTrigger value="python">Python</TabsTrigger>
          <TabsTrigger value="plc">ПЛК · МЭК 61131-3</TabsTrigger>
        </TabsList>

        <TabsContent value="python" className="grid gap-4 pt-3">
          <CodeEditor value={code} onChange={update} label="Код" minHeight="16rem" />

          <div className="grid gap-1.5">
            <Label htmlFor="playground-stdin">Ввод (stdin) — по строке на каждый input()</Label>
            <Textarea id="playground-stdin" rows={3} className="font-mono text-sm" value={stdin} onChange={(e) => setStdin(e.target.value)} />
          </div>

          <div className="flex flex-wrap gap-2">
            <Button onClick={() => run.mutate({ code, stdin })} disabled={run.isPending || !code.trim()}>
              <Play aria-hidden />
              {run.isPending ? "Выполняется…" : "Запустить"}
            </Button>
            <Button variant="ghost" onClick={() => update(EXAMPLE)}>
              Пример
            </Button>
          </div>

          {run.isError && <ErrorMessage>{errorText(run.error, "Не удалось запустить код")}</ErrorMessage>}
          {run.data && <RunOutput result={run.data} />}
        </TabsContent>

        <TabsContent value="plc" className="pt-3">
          <PlcWorkbench />
        </TabsContent>
      </Tabs>
    </div>
  );
}
