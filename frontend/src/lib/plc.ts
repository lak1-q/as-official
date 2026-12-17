import { useMutation } from "@tanstack/react-query";
import { api } from "./api";

/** Языки МЭК 61131-3: два текстовых и три графических. */
export type PlcLanguage = "ST" | "IL" | "LD" | "FBD" | "SFC";
export const TEXT_LANGUAGES: PlcLanguage[] = ["ST", "IL"];

export const LANGUAGE_INFO: Record<PlcLanguage, { title: string; hint: string }> = {
  ST: { title: "ST — структурированный текст", hint: "Паскаль-подобный язык: IF, CASE, FOR, функции и блоки." },
  IL: { title: "IL — список инструкций", hint: "Ассемблер-подобный язык с аккумулятором: LD, AND, ST, JMP, CAL." },
  LD: { title: "LD — релейно-контактные схемы", hint: "Ступени из контактов и катушек между шинами питания." },
  FBD: { title: "FBD — функциональные блоковые диаграммы", hint: "Сети из логических, арифметических и функциональных блоков." },
  SFC: { title: "SFC — последовательные функциональные схемы", hint: "Шаги, переходы с условиями и действия шагов." },
};

export const VAR_TYPES = ["BOOL", "INT", "DINT", "UINT", "REAL", "TIME", "WORD", "STRING"] as const;

export type PlcVariable = { name: string; type: string; init?: string };
export type PlcInput = { cycle: number; name: string; value: string };

// ---------------------------------------------------------------- LD
export type LdContact = { var: string; kind: "no" | "nc" | "p" | "n" };
export type LdCoilKind = "out" | "neg" | "set" | "reset" | "ton" | "tof" | "tp" | "ctu" | "ctd" | "ctud" | "r_trig" | "f_trig" | "sr" | "rs";
export type LdCoil = { var: string; kind: LdCoilKind; pt?: string; pv?: string; reset?: string; inputs?: Record<string, string> };
/** Ступень: последовательные блоки; блок — параллельные ветви; ветвь — последовательные контакты. */
export type LdRung = { blocks: LdContact[][][]; coil: LdCoil; coils?: LdCoil[]; comment?: string };
export type LdModel = { variables: PlcVariable[]; declarations?: string; rungs: LdRung[] };

// ---------------------------------------------------------------- FBD
export type FbdNode =
  | { kind: "ref"; network: string }
  | { kind: "var"; name: string }
  | { kind: "const"; value: string }
  | { kind: "op"; op: string; args: FbdNode[] }
  | { kind: "fb"; type: string; instance: string; inputs: Record<string, FbdNode>; output: string };
export type FbdBlockPort = PlcVariable & { defaultExpression?: boolean };
export type FbdFunctionBlock = { name: string; source: string; inputs: FbdBlockPort[]; outputs: FbdBlockPort[] };
export type FbdModel = { variables: PlcVariable[]; declarations?: string; autoTypes?: Record<string, string>; functionBlocks?: FbdFunctionBlock[]; networks: { id?: string; target: string; expr: FbdNode; comment?: string }[] };

// ---------------------------------------------------------------- SFC
export type SfcAction = { qualifier: "N" | "S" | "R" | "P"; var?: string; code?: string };
export type SfcStep = { name: string; initial?: boolean; actions: SfcAction[] };
export type SfcTransition = { from: string; to: string; condition: string };
export type SfcModel = { variables: PlcVariable[]; declarations?: string; steps: SfcStep[]; transitions: SfcTransition[] };

export type PlcModel = LdModel | FbdModel | SfcModel;

export type PlcError = { message: string; line: number; col: number; end_line?: number; end_col?: number; where?: string; element_id?: string };
export type PlcSymbol = { name: string; type: string; constant: boolean; input: boolean; section: string; line: number; address: string };
export type PlcCheckResult = PlcResult & { variables: PlcSymbol[] };
export type PlcResult = {
  variables?: PlcSymbol[];
  ok: boolean;
  errors: PlcError[];
  st: string | null;
  columns?: string[];
  rows?: (string | number | boolean)[][];
  runtime_error?: { cycle: number | null; line: number; message: string; where?: string; element_id?: string } | null;
  timed_out?: boolean;
  duration_ms?: number;
};

export type PlcRunBody = {
  language: PlcLanguage;
  source?: string;
  model?: PlcModel;
  cycles?: number;
  cycle_ms: number;
  inputs: PlcInput[];
};

export function usePlcRun() {
  return useMutation({ mutationFn: (body: PlcRunBody) => api<PlcResult>("/plc/run", { method: "POST", body }) });
}

export function usePlcCheck() {
  return useMutation({ mutationFn: (body: PlcRunBody) => api<PlcCheckResult>("/plc/check", { method: "POST", body }) });
}

/** Выходы стандартных блоков — для подсказок в редакторах («T1.Q», «C1.CV»). */
export const FB_OUTPUTS: Record<string, string[]> = {
  TON: ["Q", "ET"], TOF: ["Q", "ET"], TP: ["Q", "ET"], R_TRIG: ["Q"], F_TRIG: ["Q"],
  CTU: ["Q", "CV"], CTD: ["Q", "CV"], CTUD: ["QU", "QD", "CV"], SR: ["Q1"], RS: ["Q1"],
};
export const FB_INPUTS: Record<string, string[]> = {
  TON: ["IN", "PT"], TOF: ["IN", "PT"], TP: ["IN", "PT"], R_TRIG: ["CLK"], F_TRIG: ["CLK"],
  CTU: ["CU", "R", "PV"], CTD: ["CD", "LD", "PV"], CTUD: ["CU", "CD", "R", "LD", "PV"], SR: ["S1", "R"], RS: ["S", "R1"],
};

// ================================================================ примеры

const CONVEYOR_INPUTS: PlcInput[] = [
  { cycle: 1, name: "Start", value: "TRUE" },
  { cycle: 2, name: "Start", value: "FALSE" },
  { cycle: 5, name: "Sensor", value: "TRUE" },
  { cycle: 6, name: "Sensor", value: "FALSE" },
  { cycle: 7, name: "Sensor", value: "TRUE" },
  { cycle: 8, name: "Sensor", value: "FALSE" },
  { cycle: 10, name: "Stop", value: "TRUE" },
];

export type PlcExample = { source?: string; model?: PlcModel; inputs: PlcInput[]; cycles: number; cycleMs: number };

export const EXAMPLES: Record<PlcLanguage, PlcExample> = {
  ST: {
    source: `PROGRAM Conveyor
VAR
    Start : BOOL;       (* кнопка «Пуск» *)
    Stop : BOOL;        (* кнопка «Стоп» *)
    Sensor : BOOL;      (* датчик детали на ленте *)
    Motor : BOOL;       (* двигатель конвейера *)
    Ready : BOOL;       (* конвейер разогнался *)
    Parts : INT;        (* счётчик деталей *)
    Warmup : TON;
    Edge : R_TRIG;
END_VAR

(* Пуск с самоподхватом *)
Motor := (Start OR Motor) AND NOT Stop;

(* Детали считаются, только когда лента разогналась *)
Warmup(IN := Motor, PT := T#300ms);
Ready := Warmup.Q;
Edge(CLK := Sensor);
IF Ready AND Edge.Q THEN
    Parts := Parts + 1;
END_IF
END_PROGRAM
`,
    inputs: CONVEYOR_INPUTS,
    cycles: 12,
    cycleMs: 100,
  },
  IL: {
    source: `PROGRAM StartStopIL
VAR
    Start : BOOL;
    Stop : BOOL;
    Motor : BOOL;
    Lamp : BOOL;
    Delay : TON;
END_VAR
    LD   Start      (* CR := Start *)
    OR   Motor      (* самоподхват *)
    ANDN Stop       (* и не нажат «Стоп» *)
    ST   Motor
    CAL  Delay(IN := Motor, PT := T#200ms)
    LD   Delay.Q
    ST   Lamp       (* лампа — через 200 мс после пуска *)
END_PROGRAM
`,
    inputs: [
      { cycle: 1, name: "Start", value: "TRUE" },
      { cycle: 2, name: "Start", value: "FALSE" },
      { cycle: 7, name: "Stop", value: "TRUE" },
    ],
    cycles: 9,
    cycleMs: 100,
  },
  LD: {
    model: {
      variables: [
        { name: "Start", type: "BOOL" },
        { name: "Stop", type: "BOOL" },
        { name: "Motor", type: "BOOL" },
        { name: "Lamp", type: "BOOL" },
      ],
      rungs: [
        {
          comment: "пуск с самоподхватом",
          blocks: [[[{ var: "Stop", kind: "nc" }]], [[{ var: "Start", kind: "no" }], [{ var: "Motor", kind: "no" }]]],
          coil: { var: "Motor", kind: "out" },
        },
        { comment: "задержка 200 мс", blocks: [[[{ var: "Motor", kind: "no" }]]], coil: { var: "T1", kind: "ton", pt: "T#200ms" } },
        { comment: "лампа готовности", blocks: [[[{ var: "T1.Q", kind: "no" }]]], coil: { var: "Lamp", kind: "out" } },
      ],
    },
    inputs: [
      { cycle: 1, name: "Start", value: "TRUE" },
      { cycle: 2, name: "Start", value: "FALSE" },
      { cycle: 7, name: "Stop", value: "TRUE" },
    ],
    cycles: 9,
    cycleMs: 100,
  },
  FBD: {
    model: {
      variables: [
        { name: "Level", type: "INT", init: "40" },
        { name: "Pump", type: "BOOL" },
        { name: "Alarm", type: "BOOL" },
        { name: "Manual", type: "BOOL" },
      ],
      networks: [
        {
          target: "Pump",
          expr: {
            kind: "op",
            op: "OR",
            args: [
              { kind: "op", op: "GT", args: [{ kind: "var", name: "Level" }, { kind: "const", value: "80" }] },
              { kind: "var", name: "Manual" },
            ],
          },
        },
        {
          target: "Alarm",
          expr: {
            kind: "fb",
            type: "TON",
            instance: "AlarmDelay",
            output: "Q",
            inputs: {
              IN: { kind: "op", op: "GT", args: [{ kind: "var", name: "Level" }, { kind: "const", value: "95" }] },
              PT: { kind: "const", value: "T#300ms" },
            },
          },
        },
      ],
    },
    inputs: [
      { cycle: 2, name: "Level", value: "85" },
      { cycle: 4, name: "Level", value: "97" },
      { cycle: 9, name: "Level", value: "60" },
    ],
    cycles: 11,
    cycleMs: 100,
  },
  SFC: {
    model: {
      variables: [
        { name: "Red", type: "BOOL" },
        { name: "Yellow", type: "BOOL" },
        { name: "Green", type: "BOOL" },
        { name: "Rounds", type: "INT" },
      ],
      steps: [
        { name: "StopCars", initial: true, actions: [{ qualifier: "N", var: "Red" }] },
        { name: "Go", actions: [{ qualifier: "N", var: "Green" }, { qualifier: "P", code: "Rounds := Rounds + 1;" }] },
        { name: "Warn", actions: [{ qualifier: "N", var: "Yellow" }] },
      ],
      transitions: [
        { from: "StopCars", to: "Go", condition: "StopCars_T >= T#300ms" },
        { from: "Go", to: "Warn", condition: "Go_T >= T#300ms" },
        { from: "Warn", to: "StopCars", condition: "Warn_T >= T#100ms" },
      ],
    },
    inputs: [],
    cycles: 16,
    cycleMs: 100,
  },
};

/** Имена для подсказок в схемах: переменные и выходы экземпляров блоков. */
export function variableSuggestions(variables: PlcVariable[], instances: { name: string; type: string }[]): string[] {
  const names = variables.map((v) => v.name).filter(Boolean);
  for (const { name, type } of instances) for (const out of FB_OUTPUTS[type] ?? []) if (name) names.push(`${name}.${out}`);
  return names;
}
