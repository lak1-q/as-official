import assert from "node:assert/strict";
import { chromium, request } from "playwright-core";

const base = process.env.E2E_URL ?? "http://127.0.0.1:5173";
const api = await request.newContext({ baseURL: base });
let browser;
try {
  const registration = await api.post("/api/auth/register", { data: { email: `graph-decl-${Date.now()}@example.com`, password: "graph-declarations-test" } });
  assert.equal(registration.status(), 201, await registration.text());
  const { token } = await registration.json();
  browser = await chromium.launch({ executablePath: process.env.E2E_BROWSER ?? "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe", headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1050 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript((token) => {
    localStorage.setItem("asutp.token", token);
    localStorage.setItem("asutp.plc.FBD", JSON.stringify({ model: { variables: [], networks: [] }, inputs: [], cycles: 20, cycleMs: 100 }));
    localStorage.setItem("asutp.plc.SFC", JSON.stringify({ model: { variables: [], steps: [], transitions: [] }, inputs: [], cycles: 20, cycleMs: 100 }));
  }, token);
  await page.goto(`${base}/playground`);
  const ide = page.getByTestId("plc-workbench");
  const source = (language) => ide.locator(`[data-editor-label="Объявления ${language}"] .cm-content`);
  const stored = (language) => page.evaluate((language) => JSON.parse(localStorage.getItem(`asutp.plc.${language}`)).model, language);
  const step = async () => {
    await ide.getByRole("button", { name: "Один цикл", exact: true }).click();
    await ide.getByTestId("trace-table").waitFor();
    await page.waitForFunction(() => !document.querySelector('[aria-label="Один цикл"]')?.disabled);
  };
  const cell = async (name) => {
    const columns = await ide.getByTestId("trace-table").locator("th").allTextContents();
    return ide.getByTestId("trace-table").locator("tbody tr:last-child td").nth(columns.findIndex((column) => column.trim() === name)).textContent();
  };

  await ide.getByRole("tab", { name: "FBD", exact: true }).click();
  await ide.locator("summary").filter({ hasText: "Вставка" }).click();
  await ide.getByRole("button", { name: "Сеть FBD", exact: true }).click();
  assert.ok((await source("FBD").innerText()).includes("Output1 : BOOL;"));
  await ide.getByRole("button", { name: "Отменить изменение", exact: true }).click();
  assert.equal(await ide.getByTestId("fbd-network").count(), 0);
  await ide.getByRole("button", { name: "Повторить изменение", exact: true }).click();
  await ide.getByLabel("Блок", { exact: true }).selectOption("ADD");
  assert.ok((await source("FBD").innerText()).includes("Output1 : DINT;"));
  const fbdText = await source("FBD").innerText();
  await source("FBD").click(); await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.insertText(fbdText.replace("Input1 : DINT;", "Input1 : DINT := 2;").replace("Input2 : DINT;", "Input2 : DINT := 3;"));
  await step();
  assert.equal(await cell("Output1"), "5");
  await ide.getByRole("button", { name: "К редактированию", exact: true }).click();
  await ide.getByRole("button", { name: "Сеть", exact: true }).click();
  await ide.getByTestId("fbd-network").last().getByLabel("Вид входа").first().selectOption("fb");
  assert.ok((await stored("FBD")).declarations.includes("T1 : TON;"));
  await ide.getByRole("button", { name: "Собрать проект", exact: true }).click();
  await ide.getByText("Сборка завершена. Ошибок: 0.", { exact: true }).waitFor();

  await ide.getByRole("tab", { name: "SFC", exact: true }).click();
  await ide.locator("summary").filter({ hasText: "Вставка" }).click();
  await ide.getByRole("button", { name: "Шаг SFC", exact: true }).click();
  await source("SFC").locator(".cm-line").filter({ hasText: "Step1_T : TIME;" }).waitFor();
  await ide.getByRole("button", { name: "действие", exact: true }).click();
  await ide.getByLabel("Переменная действия").fill("Motor");
  await ide.getByLabel("Переменная действия").press("Enter");
  assert.ok((await source("SFC").innerText()).includes("Motor : BOOL;"));
  await ide.getByLabel("Имя шага").fill("Idle"); await ide.getByLabel("Имя шага").press("Enter");
  assert.ok((await stored("SFC")).declarations.includes("Idle_X : BOOL;"));
  assert.ok(!(await stored("SFC")).declarations.includes("Step1_X"));
  await ide.getByRole("button", { name: "Отменить изменение", exact: true }).click();
  assert.ok((await stored("SFC")).declarations.includes("Step1_X : BOOL;"));
  await ide.getByRole("button", { name: "Повторить изменение", exact: true }).click();
  await step();
  assert.equal(await cell("Motor"), "TRUE");
  assert.equal(await cell("Idle_X"), "TRUE");
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.deepEqual(errors, []);
  console.log("FBD/SFC: text declarations, automatic types and state variables, undo/redo, native execution and mobile layout passed.");
} finally { await browser?.close(); await api.dispose(); }
