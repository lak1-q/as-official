import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium, request } from "playwright-core";

const base = process.env.E2E_URL ?? "http://127.0.0.1:5173";
const api = await request.newContext({ baseURL: base });
let browser;
try {
  const registration = await api.post("/api/auth/register", { data: { email: `fbd-canvas-${Date.now()}@example.com`, password: "fbd-canvas-browser-test" } });
  assert.equal(registration.status(), 201, await registration.text());
  const { token } = await registration.json();
  browser = await chromium.launch({ executablePath: process.env.E2E_BROWSER ?? "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe", headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript((token) => {
    localStorage.setItem("asutp.token", token);
    localStorage.setItem("asutp.plc.FBD", JSON.stringify({ inputs: [], cycles: 20, cycleMs: 100, model: {
      variables: [{ name: "Start", type: "BOOL", init: "TRUE" }, { name: "Permit", type: "BOOL", init: "TRUE" }, { name: "Motor", type: "BOOL" }, { name: "Lamp", type: "BOOL" }, { name: "Level", type: "INT", init: "10" }],
      networks: [{ target: "Motor", expr: { kind: "op", op: "AND", args: [{ kind: "var", name: "Start" }, { kind: "var", name: "Permit" }] } }, { target: "Lamp", expr: { kind: "ref", network: "Motor" } }],
    } }));
  }, token);
  await page.goto(`${base}/playground`);
  const ide = page.getByTestId("plc-workbench");
  await ide.getByRole("tab", { name: "FBD", exact: true }).click();
  const editor = ide.getByTestId("fbd-editor");
  const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem("asutp.plc.FBD")).model);
  const step = async () => {
    await ide.getByRole("button", { name: "Один цикл", exact: true }).click();
    await ide.getByTestId("trace-table").waitFor();
    await page.waitForFunction(() => !document.querySelector('[aria-label="Один цикл"]')?.disabled);
  };
  const cell = async (name) => {
    const headers = await ide.getByTestId("trace-table").locator("th").allTextContents();
    return ide.getByTestId("trace-table").locator("tbody tr:last-child td").nth(headers.findIndex((header) => header.trim() === name)).textContent();
  };

  const first = editor.getByTestId("fbd-network").first();
  await first.getByRole("button", { name: "Вход IN2", exact: true }).click();
  assert.equal(await first.getByLabel("Переменная", { exact: true }).inputValue(), "Permit");
  await first.getByRole("button", { name: "Соединение входа IN1", exact: true }).click({ button: "right" });
  await editor.getByRole("menuitem", { name: "Вставить блок в соединение" }).click();
  await page.getByLabel("Найти блок FBD").fill("NOT");
  await page.getByRole("button", { name: "Выбрать блок NOT", exact: true }).click();
  assert.equal((await stored()).networks[0].expr.args[0].args[0].name, "Start");
  await step();
  assert.equal(await cell("Motor"), "FALSE");
  assert.equal(await cell("Lamp"), "FALSE");
  await ide.getByRole("button", { name: "К редактированию", exact: true }).click();
  await ide.getByRole("button", { name: "Отменить изменение", exact: true }).click();
  assert.equal((await stored()).networks[0].expr.args[0].kind, "var");

  await first.getByRole("button", { name: "Результат Motor", exact: true }).dblclick();
  await editor.getByLabel("Подпись элемента FBD").fill("Drive");
  await editor.getByLabel("Подпись элемента FBD").press("Enter");
  assert.equal((await stored()).networks[1].expr.network, "Drive");
  await step();
  assert.equal(await cell("Drive"), "TRUE");
  assert.equal(await cell("Lamp"), "TRUE");
  await ide.getByRole("button", { name: "К редактированию", exact: true }).click();

  await first.getByRole("button", { name: "Переменная Start", exact: true }).focus();
  await page.keyboard.press("F2");
  const assistant = page.getByRole("dialog");
  assert.equal(await assistant.getByRole("button", { name: /Level/ }).count(), 0);
  await page.keyboard.press("Escape");
  await first.getByRole("button", { name: "Выходное соединение сети", exact: true }).click();
  await editor.getByRole("button", { name: "Вставить блок", exact: true }).click();
  await page.getByLabel("Найти блок FBD").fill("TON");
  await page.getByRole("button", { name: "Выбрать блок TON", exact: true }).click();
  await editor.getByRole("button", { name: "Дублировать сеть", exact: true }).click();
  let model = await stored();
  assert.equal(model.networks[0].expr.instance, "T1");
  assert.equal(model.networks[1].expr.instance, "T1_copy1");
  assert.equal(model.networks[1].expr.inputs.IN.op, "AND");
  const checked = await api.post("/api/plc/check", { headers: { Authorization: `Bearer ${token}` }, data: { language: "FBD", model } });
  assert.equal((await checked.json()).ok, true);

  await editor.getByLabel("Комментарий сети FBD").fill("Задержка разрешения");
  await editor.getByLabel("Комментарий сети FBD").press("Tab");
  await editor.getByRole("button", { name: "Сеть вверх", exact: true }).click();
  assert.equal((await stored()).networks[0].comment, "Задержка разрешения");
  await editor.getByRole("button", { name: "Сеть перед", exact: true }).click();
  assert.equal((await stored()).networks.length, 4);
  await editor.getByRole("button", { name: "Свернуть сеть 1", exact: true }).click();
  await editor.getByRole("button", { name: "Развернуть сеть 1", exact: true }).click();
  if (process.env.E2E_SHOTS) { mkdirSync(process.env.E2E_SHOTS, { recursive: true }); await page.screenshot({ path: `${process.env.E2E_SHOTS}/fbd-desktop.png`, fullPage: true }); }
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  if (process.env.E2E_SHOTS) { mkdirSync(process.env.E2E_SHOTS, { recursive: true }); await page.screenshot({ path: `${process.env.E2E_SHOTS}/fbd-mobile.png`, fullPage: true }); }
  assert.deepEqual(errors, []);
  console.log("FBD canvas: port/wire selection, insertion preserving logic, inline labels, references, assistant, FB duplication, network management, undo across simulation and mobile passed.");
} finally { await browser?.close(); await api.dispose(); }
