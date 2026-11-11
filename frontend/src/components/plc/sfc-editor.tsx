import { Plus } from "lucide-react";
import type { ReactNode } from "react";
import type { SfcAction, SfcModel, SfcStep } from "@/lib/plc";
import { MiniButton, MiniSelect, NameInput, RemoveButton, Suggestions } from "./controls";
import { GraphicalDeclarationsEditor } from "./graphical-declarations-editor";
import { declareSfcElements, freshName, renameStepReferences } from "./graphical-declarations";
import { GraphicalHistoryTools, graphicalHistoryKey, useGraphicalHistory } from "./use-graphical-history";

const QUALIFIERS: Record<SfcAction["qualifier"], string> = {
  N: "N — пока шаг активен",
  S: "S — установить",
  R: "R — сбросить",
  P: "P — один раз при входе",
};

function actionText(a: SfcAction): string {
  const body = a.code ? a.code.replace(/\s+/g, " ").trim() : (a.var ?? "");
  return `${a.qualifier}  ${body.length > 26 ? body.slice(0, 25) + "…" : body}`;
}

// ================================================================ диаграмма

const CX = 150;
const STEP_W = 130;
const STEP_H = 34;

export function SfcDiagram({ model, values }: { model: SfcModel; values?: Record<string, unknown> }) {
  const parts: ReactNode[] = [];
  const index = new Map(model.steps.map((s, i) => [s.name, i]));
  let y = 10;
  const tops: number[] = [];
  model.steps.forEach((step, i) => {
    tops.push(y);
    const jumps = model.transitions.filter((t) => t.from === step.name && index.get(t.to) !== i + 1).length;
    y += STEP_H + 64 + jumps * 22;
  });
  const height = y;
  model.steps.forEach((step, i) => {
    const top = tops[i];
    const left = CX - STEP_W / 2;
    const active = values?.[`${step.name}_x`.toLowerCase()] === true;
    parts.push(<rect key={`s${i}`} data-step-name={step.name} data-active={active} x={left} y={top} width={STEP_W} height={STEP_H} className="fill-card stroke-foreground stroke-[1.5]" />);
    if (values) parts.push(<text key={`time${i}`} x={CX + STEP_W / 2 + 5} y={top + STEP_H + 13} className="fill-muted-foreground font-mono text-[9px]">{String(values[`${step.name}_t`.toLowerCase()] ?? "—")}</text>);
    if (step.initial) parts.push(<rect key={`si${i}`} x={left + 4} y={top + 4} width={STEP_W - 8} height={STEP_H - 8} className="fill-none stroke-foreground stroke-1" />);
    parts.push(
      <text key={`st${i}`} x={CX} y={top + STEP_H / 2 + 4} textAnchor="middle" className="fill-foreground text-[12px] font-semibold">
        {step.name || "?"}
      </text>,
    );
    if (step.actions.length) {
      const ax = CX + STEP_W / 2 + 18;
      const ah = Math.max(STEP_H, step.actions.length * 16 + 8);
      parts.push(
        <path key={`al${i}`} d={`M ${CX + STEP_W / 2} ${top + STEP_H / 2} H ${ax}`} className="stroke-muted-foreground stroke-1" />,
        <rect key={`ab${i}`} x={ax} y={top} width={190} height={ah} className="fill-muted/40 stroke-muted-foreground stroke-1" />,
        ...step.actions.map((a, k) => (
          <text key={`a${i}.${k}`} x={ax + 8} y={top + 16 + k * 16} className="fill-foreground font-mono text-[10px]">
            {actionText(a)}
          </text>
        )),
      );
    }
    let jumpY = top + STEP_H + 54;
    model.transitions.forEach((t, k) => {
      if (t.from !== step.name) return;
      const target = index.get(t.to);
      if (target === i + 1) {
        const barY = top + STEP_H + 32;
        parts.push(
          <path key={`tl${k}`} d={`M ${CX} ${top + STEP_H} V ${tops[target]}`} className="stroke-foreground stroke-[1.5]" />,
          <path key={`tb${k}`} d={`M ${CX - 14} ${barY} H ${CX + 14}`} className="stroke-foreground stroke-[3]" />,
          <text key={`tc${k}`} x={CX - 20} y={barY + 4} textAnchor="end" className="fill-primary font-mono text-[10px]">
            {t.condition}
          </text>,
        );
      } else {
        parts.push(
          <path key={`jl${k}`} d={`M ${CX} ${top + STEP_H} V ${jumpY - 10} H ${CX - 40} V ${jumpY + 6}`} className="fill-none stroke-foreground stroke-[1.5]" />,
          <path key={`jb${k}`} d={`M ${CX - 52} ${jumpY - 2} H ${CX - 28}`} className="stroke-foreground stroke-[3]" />,
          <text key={`jc${k}`} x={CX - 58} y={jumpY + 2} textAnchor="end" className="fill-primary font-mono text-[10px]">
            {t.condition}
          </text>,
          <text key={`jt${k}`} x={CX - 36} y={jumpY + 20} className="fill-muted-foreground text-[10px]">
            → к шагу {t.to || "?"}
          </text>,
        );
        jumpY += 22;
      }
    });
  });
  const width = CX + STEP_W / 2 + 220;
  return (
    <div className="overflow-x-auto rounded-xl border bg-card p-2">
      <svg viewBox={`-140 0 ${width + 140} ${height}`} width={width + 140} height={height} className="mx-auto block max-w-none" role="img" aria-label="Диаграмма SFC">
        {parts}
      </svg>
    </div>
  );
}

// ================================================================ редактор

export function SfcEditor({ value, onChange, showVariables = true }: { value: SfcModel; onChange: (m: SfcModel) => void; showVariables?: boolean }) {
  const history = useGraphicalHistory(value, onChange, declareSfcElements);
  const commit = history.commit;
  const stepNames = value.steps.map((s) => s.name);
  const names = [...value.variables.map((v) => v.name), ...stepNames.flatMap((n) => [`${n}_X`, `${n}_T`])];

  const setStep = (i: number, patch: Partial<SfcStep>) => {
    const old = value.steps[i].name;
    const steps = value.steps.map((s, j) => (j === i ? { ...s, ...patch } : patch.initial ? { ...s, initial: false } : s));
    // Переименование шага — переходы следуют за ним.
    const transitions =
      patch.name !== undefined && patch.name !== old
        ? value.transitions.map((t) => ({ ...t, from: t.from.toLowerCase() === old.toLowerCase() ? patch.name! : t.from, to: t.to.toLowerCase() === old.toLowerCase() ? patch.name! : t.to }))
        : value.transitions;
    const next = { ...value, steps, transitions };
    commit(patch.name !== undefined && patch.name !== old ? renameStepReferences(next, old, patch.name) : next);
  };
  const setAction = (i: number, k: number, patch: Partial<SfcAction>) =>
    setStep(i, { actions: value.steps[i].actions.map((a, j) => (j === k ? { ...a, ...patch } : a)) });
  const setTransition = (k: number, patch: Partial<SfcModel["transitions"][number]>) =>
    commit({ ...value, transitions: value.transitions.map((t, j) => (j === k ? { ...t, ...patch } : t)) });

  return (
    <div className="grid gap-4" data-testid="sfc-editor" onKeyDown={(event) => graphicalHistoryKey(event, history)}>
      {showVariables && <GraphicalDeclarationsEditor language="SFC" model={value} onChange={onChange} />}
      <GraphicalHistoryTools history={history} />
      <Suggestions id="sfc-names" names={names} />
      <SfcDiagram model={value} />
      <p className="text-xs text-muted-foreground">
        У каждого шага есть переменные <code>Имя_X</code> (шаг активен) и <code>Имя_T</code> (сколько он активен) — их можно использовать в условиях переходов.
      </p>

      <div className="grid gap-2">
        <div className="text-sm font-semibold">Шаги</div>
        {value.steps.map((step, i) => (
          <div key={i} className="grid gap-1.5 rounded-xl border p-2" data-testid="sfc-step">
            <div className="flex flex-wrap items-center gap-1.5 text-sm">
              <NameInput className="w-32" aria-label="Имя шага" value={step.name} onCommit={(name) => setStep(i, { name })} />
              <label className="flex items-center gap-1 text-xs">
                <input type="radio" name="sfc-initial" checked={Boolean(step.initial)} onChange={() => setStep(i, { initial: true })} />
                начальный
              </label>
              <span className="flex-1" />
              <RemoveButton
                label={`Удалить шаг ${step.name}`}
                onClick={() =>
                  commit({
                    ...value,
                    steps: value.steps.filter((_, j) => j !== i),
                    transitions: value.transitions.filter((t) => t.from !== step.name && t.to !== step.name),
                  })
                }
              />
            </div>
            {step.actions.map((action, k) => (
              <div key={k} className="flex flex-wrap items-start gap-1.5 pl-3">
                <MiniSelect aria-label="Квалификатор" value={action.qualifier} onChange={(e) => setAction(i, k, { qualifier: e.target.value as SfcAction["qualifier"] })}>
                  {Object.entries(QUALIFIERS).map(([q, label]) => (
                    <option key={q} value={q} disabled={action.code !== undefined && (q === "S" || q === "R")}>
                      {label}
                    </option>
                  ))}
                </MiniSelect>
                <MiniSelect
                  aria-label="Вид действия"
                  value={action.code !== undefined ? "code" : "var"}
                  onChange={(e) => setAction(i, k, e.target.value === "code" ? { code: "", var: undefined } : { code: undefined, var: "" })}
                >
                  <option value="var">переменная</option>
                  <option value="code" disabled={action.qualifier === "S" || action.qualifier === "R"}>код ST (N/P)</option>
                </MiniSelect>
                {action.code !== undefined ? (
                  <textarea
                    aria-label="Код действия"
                    spellCheck={false}
                    rows={Math.max(1, action.code.split("\n").length)}
                    className="min-w-56 flex-1 rounded-md border border-input bg-background px-2 py-1 font-mono text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                    value={action.code}
                    onChange={(e) => setAction(i, k, { code: e.target.value })}
                  />
                ) : (
                  <NameInput className="w-28" list="sfc-names" aria-label="Переменная действия" value={action.var ?? ""} onCommit={(name) => setAction(i, k, { var: name })} />
                )}
                <RemoveButton label="Удалить действие" onClick={() => setStep(i, { actions: step.actions.filter((_, j) => j !== k) })} />
              </div>
            ))}
            <MiniButton className="ml-3 justify-self-start" onClick={() => setStep(i, { actions: [...step.actions, { qualifier: "N", var: "" }] })}>
              <Plus aria-hidden /> действие
            </MiniButton>
          </div>
        ))}
        <MiniButton
          data-add-step=""
          className="justify-self-start"
          onClick={() => commit({ ...value, steps: [...value.steps, { name: freshName("Step", stepNames), initial: value.steps.length === 0, actions: [] }] })}
        >
          <Plus aria-hidden /> Шаг
        </MiniButton>
      </div>

      <div className="grid gap-2">
        <div className="text-sm font-semibold">Переходы</div>
        {value.transitions.map((t, k) => (
          <div key={k} className="flex flex-wrap items-center gap-1.5 text-sm" data-testid="sfc-transition">
            <MiniSelect aria-label="Из шага" value={t.from} onChange={(e) => setTransition(k, { from: e.target.value })}>
              {stepNames.map((n) => (
                <option key={n}>{n}</option>
              ))}
            </MiniSelect>
            <span>→</span>
            <MiniSelect aria-label="В шаг" value={t.to} onChange={(e) => setTransition(k, { to: e.target.value })}>
              {stepNames.map((n) => (
                <option key={n}>{n}</option>
              ))}
            </MiniSelect>
            <span className="text-muted-foreground">если</span>
            <NameInput className="min-w-40 flex-1" list="sfc-names" aria-label="Условие перехода" value={t.condition} onCommit={(condition) => setTransition(k, { condition })} />
            <RemoveButton label="Удалить переход" onClick={() => commit({ ...value, transitions: value.transitions.filter((_, j) => j !== k) })} />
          </div>
        ))}
        <MiniButton
          className="justify-self-start"
          disabled={!stepNames.length}
          onClick={() => commit({ ...value, transitions: [...value.transitions, { from: stepNames[0], to: stepNames[stepNames.length - 1], condition: "TRUE" }] })}
        >
          <Plus aria-hidden /> Переход
        </MiniButton>
      </div>
    </div>
  );
}
