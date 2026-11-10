import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PlcWorkbench } from "./plc-workbench";

vi.mock("@/components/code/code-editor", () => ({ CodeEditor: ({ value, onChange, label }: { value: string; onChange: (value: string) => void; label: string }) => <textarea aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} /> }));

const variables = [{ name: "Sensor", type: "BOOL", constant: false, input: true, address: "%IX0.0" }];
function mockApi() {
  const fetchMock = vi.fn().mockImplementation(async (url: string, options: RequestInit) => {
    const body = JSON.parse(options.body as string);
    return Response.json(url.endsWith("/check") ? { ok: true, errors: [], st: null, variables } : { ok: true, errors: [], st: null, variables, columns: ["Цикл", "Время", "Sensor"], rows: Array.from({ length: body.cycles }, (_, i) => [i, `T#${i * 100}ms`, i > 0]) });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}
function setup() {
  localStorage.setItem("asutp.plc.ST", JSON.stringify({ source: "PROGRAM Main\nVAR Sensor : BOOL; END_VAR\nSensor := NOT Sensor;\nEND_PROGRAM", inputs: [{ cycle: 2, name: "Sensor", value: "TRUE" }], cycles: 3, cycleMs: 100 }));
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { mutations: { retry: false } } })}><PlcWorkbench /></QueryClientProvider>);
}
beforeEach(() => localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

describe("Рабочий процесс IDE ПЛК", () => {
  it("сразу выполняет один цикл после проверки, отсекая будущие входы", async () => {
    const fetchMock = mockApi(); setup();
    expect(screen.getByRole("button", { name: "Запустить симуляцию" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: /Подключиться к симулятору/ })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Один цикл" }));
    await screen.findByTestId("trace-table");
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(["/api/plc/check", "/api/plc/run"]);
    const request = JSON.parse(fetchMock.mock.calls[1][1].body);
    expect(request.cycles).toBe(1); expect(request.inputs).toEqual([]);
    expect(within(screen.getByTestId("plc-watch")).getByText("FALSE")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Один цикл" }));
    await waitFor(() => expect(within(screen.getByTestId("plc-watch")).getByText("TRUE")).toBeInTheDocument());
    expect(JSON.parse(fetchMock.mock.calls[2][1].body).cycles).toBe(2);
  });

  it("останавливается на границе цикла и продолжает без пропуска", async () => {
    const fetchMock = mockApi(); setup();
    await userEvent.click(screen.getByRole("button", { name: "Запустить симуляцию" }));
    await screen.findByTestId("trace-table");
    await userEvent.click(screen.getByRole("button", { name: "Остановить симуляцию" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Один цикл" })).toBeEnabled());
    const completed = fetchMock.mock.calls.filter((c) => c[0].endsWith("/run")).length;
    await userEvent.click(screen.getByRole("button", { name: "Один цикл" }));
    await waitFor(() => expect(fetchMock.mock.calls.filter((c) => c[0].endsWith("/run"))).toHaveLength(completed + 1));
    expect(JSON.parse(fetchMock.mock.lastCall?.[1].body).cycles).toBe(completed + 1);
  });

  it("показывает ошибки проверки при прямом запуске", async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ ok: false, errors: [{ message: "Переменная missing не объявлена", line: 3, col: 1 }], st: null, variables: [] }));
    vi.stubGlobal("fetch", fetchMock);
    setup();
    await userEvent.click(screen.getByRole("button", { name: "Запустить симуляцию" }));
    expect(await screen.findByText("Переменная missing не объявлена")).toBeInTheDocument();
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(["/api/plc/check"]);
    expect(screen.getByRole("button", { name: "Запустить симуляцию" })).toBeEnabled();
  });

  it("отбрасывает ответ сборки устаревшего исходника", async () => {
    let resolve!: (value: Response) => void;
    vi.stubGlobal("fetch", vi.fn().mockImplementation(() => new Promise<Response>((done) => { resolve = done; })));
    setup(); await userEvent.click(screen.getByRole("button", { name: "Собрать проект" }));
    fireEvent.change(screen.getByLabelText("Программа на ST"), { target: { value: "Sensor := TRUE;" } });
    await act(async () => resolve(Response.json({ ok: true, errors: [], st: null, variables })));
    expect(screen.queryByText("Сборка завершена. Ошибок: 0.")).not.toBeInTheDocument();
  });

  it("получает подсказки из сборки и размещает параметры в ресурсах", async () => {
    mockApi(); setup(); await userEvent.click(screen.getByRole("button", { name: "Собрать проект" }));
    await screen.findByText("Сборка завершена. Ошибок: 0.");
    await userEvent.click(screen.getByRole("button", { name: "Конфигурация задачи" }));
    expect(screen.getByLabelText("Число циклов")).toHaveValue(3);
    expect(document.querySelector('#plc-input-names option[value="%IX0.0"]')).toBeInTheDocument();
  });

  it("собирает объявления и реализацию вместе, поддерживает F11 и Ctrl+S", async () => {
    const fetchMock = mockApi(); setup();
    fireEvent.change(screen.getByLabelText("Объявления ST"), { target: { value: "PROGRAM Edited\nVAR x : INT; END_VAR" } });
    fireEvent.change(screen.getByLabelText("Программа на ST"), { target: { value: "x := x + 1;" } });
    fireEvent.keyDown(window, { key: "F11" });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.source).toContain("PROGRAM Edited\nVAR x : INT; END_VAR\nx := x + 1;");
    expect(body.source.match(/END_PROGRAM/g)).toHaveLength(1);
    fireEvent.keyDown(window, { key: "s", ctrlKey: true });
    expect(JSON.parse(localStorage.getItem("asutp.plc.ST")!).source).toBe(body.source);
  });

  it("выбирает снимок цикла из трассировки и сбрасывает симуляцию", async () => {
    mockApi(); setup();
    await userEvent.click(screen.getByRole("button", { name: "Запустить симуляцию" }));
    await waitFor(() => expect(screen.getByLabelText("Просмотр цикла")).toHaveAttribute("max", "2"));
    fireEvent.change(screen.getByLabelText("Просмотр цикла"), { target: { value: "0" } });
    expect(within(screen.getByTestId("plc-watch")).getByText("FALSE")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: "Сбросить симуляцию" })).toBeEnabled());
    await userEvent.click(screen.getByRole("button", { name: "Сбросить симуляцию" }));
    expect(screen.queryByTestId("trace-table")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Один цикл" }));
    expect(await screen.findByTestId("trace-table")).toBeInTheDocument();
    expect(within(screen.getByTestId("plc-watch")).getByText("FALSE")).toBeInTheDocument();
  });
});
