import { useEffect, useRef, useState } from "react";
import { api, errorText } from "@/lib/api";
import type { PlcCheckResult, PlcResult, PlcRunBody } from "@/lib/plc";

/** Stateful UI over deterministic simulator prefixes. Stop is a scan boundary.
 * Each request replays the immutable input schedule to the next scan; no
 * persistent server session or physical PLC connection is implied.
 */
export function usePlcSession(body: PlcRunBody) {
  const signature = JSON.stringify(body);
  const epoch = useRef(0), runningRef = useRef(false), position = useRef(0), lock = useRef(false);
  const [running, setRunning] = useState(false);
  const [phase, setPhase] = useState<"build" | "run">();
  const [checked, setChecked] = useState<{ signature: string; result: PlcCheckResult }>();
  const [output, setOutput] = useState<{ signature: string; result: PlcResult }>();
  const [error, setError] = useState("");

  useEffect(() => {
    epoch.current += 1; runningRef.current = false; position.current = 0; lock.current = false;
    setRunning(false); setPhase(undefined); setError("");
    setChecked(undefined); setOutput(undefined);
    return () => { epoch.current += 1; runningRef.current = false; };
  }, [signature]);

  const check = checked?.signature === signature ? checked.result : undefined;
  const result = output?.signature === signature ? output.result : undefined;

  const verify = async (ticket: number) => {
    setPhase("build");
    try {
      const data = await api<PlcCheckResult>("/plc/check", { method: "POST", body });
      if (ticket !== epoch.current) return false;
      setChecked({ signature, result: data });
      setOutput(undefined);
      position.current = 0;
      return data.ok;
    } catch (exc) {
      if (ticket === epoch.current) setError(errorText(exc, "Не удалось выполнить сборку"));
      return false;
    }
  };

  const build = async () => {
    if (lock.current) return;
    lock.current = true;
    setError("");
    const ticket = epoch.current;
    try {
      await verify(ticket);
    } finally {
      if (ticket === epoch.current) {
        lock.current = false;
        setPhase(undefined);
      }
    }
  };

  const advance = async (continuous: boolean) => {
    const finished = position.current >= body.cycles || !!result?.runtime_error;
    if (lock.current || (!continuous && finished)) return;
    const ticket = epoch.current;
    lock.current = true;
    setError("");
    try {
      if (!check?.ok && !await verify(ticket)) return;
      if (ticket !== epoch.current) return;
      if (finished) {
        position.current = 0;
        setOutput(undefined);
      }
      setPhase("run");
      runningRef.current = continuous;
      setRunning(continuous);
      do {
        const cycles = position.current + 1;
        const data = await api<PlcResult>("/plc/run", { method: "POST", body: { ...body, cycles, inputs: body.inputs.filter((input) => input.cycle < cycles) } });
        if (ticket !== epoch.current) return;
        setOutput({ signature, result: data });
        position.current = data.rows?.length ?? 0;
        if (!data.ok || data.runtime_error || position.current < cycles) break;
        if (continuous && runningRef.current && position.current < body.cycles) {
          await new Promise((resolve) => setTimeout(resolve, Math.min(body.cycle_ms, 150)));
        }
      } while (continuous && runningRef.current && position.current < body.cycles);
    } catch (exc) {
      if (ticket === epoch.current) setError(errorText(exc, "Не удалось выполнить цикл"));
    } finally {
      if (ticket === epoch.current) {
        runningRef.current = false;
        lock.current = false;
        setRunning(false);
        setPhase(undefined);
      }
    }
  };

  return {
    running, pending: phase !== undefined, executing: phase === "run", check, result, error, build,
    start: () => advance(true), step: () => advance(false),
    stop: () => { runningRef.current = false; setRunning(false); },
    reset: () => { if (!lock.current) { position.current = 0; setOutput(undefined); setError(""); } },
  };
}
