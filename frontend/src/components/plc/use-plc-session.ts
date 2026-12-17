import { useEffect, useRef, useState } from "react";
import { api, errorText, tokenStore } from "@/lib/api";
import type { PlcCheckResult, PlcResult, PlcRunBody } from "@/lib/plc";

type LiveResult = PlcResult & { running: boolean; total_cycles: number };

/** One authenticated WebSocket owns one persistent, isolated PLC process. */
export function usePlcSession(body: PlcRunBody) {
  const signature = JSON.stringify(body);
  const epoch = useRef(0);
  const connection = useRef<WebSocket | undefined>(undefined);
  const connected = useRef(false);
  const busy = useRef(false);
  const [online, setOnline] = useState(false);
  const [phase, setPhase] = useState<"build" | "connect" | "command">();
  const [checked, setChecked] = useState<{ signature: string; result: PlcCheckResult }>();
  const [output, setOutput] = useState<{ signature: string; result: LiveResult }>();
  const [error, setError] = useState("");
  const [writeNotice, setWriteNotice] = useState("");

  useEffect(() => {
    epoch.current += 1;
    connection.current?.close(); connection.current = undefined;
    connected.current = false; busy.current = false;
    setOnline(false); setPhase(undefined); setError(""); setChecked(undefined); setOutput(undefined); setWriteNotice("");
    return () => { epoch.current += 1; connection.current?.close(); connected.current = false; };
  }, [signature]);

  const check = checked?.signature === signature ? checked.result : undefined;
  const result = output?.signature === signature ? output.result : undefined;
  const running = result?.running ?? false;

  const verify = async (ticket: number) => {
    setPhase("build");
    try {
      const data = await api<PlcCheckResult>("/plc/check", { method: "POST", body });
      if (ticket !== epoch.current) return false;
      setChecked({ signature, result: data });
      return data.ok;
    } catch (exc) {
      if (ticket === epoch.current) setError(errorText(exc, "Не удалось выполнить сборку"));
      return false;
    }
  };

  const build = async () => {
    if (busy.current || running) return;
    busy.current = true; setError("");
    const ticket = epoch.current;
    try { await verify(ticket); }
    finally { if (ticket === epoch.current) { busy.current = false; setPhase(undefined); } }
  };

  const connect = (ticket: number) => new Promise<void>((resolve, reject) => {
    setPhase("connect");
    const socket = new WebSocket(`${location.protocol === "https:" ? "wss:" : "ws:"}//${location.host}/api/plc/live`);
    connection.current = socket;
    let ready = false;
    const timeout = setTimeout(() => { reject(new Error("Симулятор не ответил вовремя")); socket.close(); }, 20000);
    socket.onopen = () => {
      if (ticket !== epoch.current) { socket.close(); return; }
      socket.send(JSON.stringify({ token: tokenStore.get(), body }));
    };
    socket.onmessage = (event) => {
      if (ticket !== epoch.current) return;
      const data = JSON.parse(event.data);
      if (data.type === "state") {
        setOutput({ signature, result: data });
        if (!ready) { ready = true; clearTimeout(timeout); connected.current = true; setOnline(true); resolve(); }
        if (data.command) { busy.current = false; setPhase(undefined); }
      } else if (data.type === "compile_error") {
        setChecked({ signature, result: data });
      } else if (data.type === "error") {
        setError(data.message); busy.current = false; setPhase(undefined);
      } else if (data.type === "written") {
        setWriteNotice(`${data.name}: запись перед циклом ${data.cycle}`);
      }
    };
    socket.onerror = () => {
      if (!ready) reject(new Error("Не удалось подключиться к симулятору"));
    };
    socket.onclose = () => {
      clearTimeout(timeout);
      if (!ready) reject(new Error("Сессия ПЛК не создана"));
      if (ticket !== epoch.current) return;
      connected.current = false; busy.current = false; connection.current = undefined;
      setOnline(false);
      setPhase(undefined);
      setOutput((previous) => previous && ({ ...previous, result: { ...previous.result, running: false } }));
      if (ready) setError("Соединение с ПЛК закрыто. Следующий пуск создаст новую симуляцию.");
    };
  });

  const send = (command: string, extra = {}) => {
    if (!connected.current || connection.current?.readyState !== WebSocket.OPEN) return false;
    connection.current.send(JSON.stringify({ command, ...extra }));
    return true;
  };

  const advance = async (command: "start" | "step") => {
    if (busy.current || running || result?.runtime_error) return;
    busy.current = true; setError("");
    const ticket = epoch.current;
    let sent = false;
    try {
      if (!connected.current) {
        if (!check?.ok && !await verify(ticket)) return;
        if (ticket !== epoch.current) return;
        await connect(ticket);
      }
      if (ticket !== epoch.current) return;
      setPhase("command"); sent = send(command);
    } catch (exc) {
      if (ticket === epoch.current) setError(exc instanceof Error ? exc.message : "Не удалось запустить ПЛК");
    } finally {
      if (!sent && ticket === epoch.current) { busy.current = false; setPhase(undefined); }
    }
  };

  return {
    running, pending: running || phase !== undefined, executing: running || phase === "command",
    check, result, error, build, writeNotice,
    totalCycles: result?.total_cycles ?? 0,
    canWrite: online && !!result && !result.runtime_error,
    start: () => advance("start"), step: () => advance("step"),
    stop: () => send("pause"),
    reset: () => {
      if (running || busy.current) return;
      setError(""); setWriteNotice("");
      if (result?.runtime_error) {
        // Recreate even a worker killed by a hard watchdog timeout.
        epoch.current += 1; connection.current?.close(); connection.current = undefined;
        connected.current = false; setOnline(false); setOutput(undefined); setPhase(undefined);
      } else {
        busy.current = true; setPhase("command");
        if (!send("reset")) { busy.current = false; setPhase(undefined); setOutput(undefined); }
      }
    },
    write: (name: string, value: string) => { setError(""); setWriteNotice(""); send("write", { name, value }); },
  };
}
