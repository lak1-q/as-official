// Local UI acceptance: build or run directly -> inspect.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium, request } from "playwright-core";

const base = process.env.E2E_URL ?? "http://127.0.0.1:5173";
const browserPath = process.env.E2E_BROWSER ?? "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const shots = process.env.E2E_SHOTS ?? "e2e/shots/plc-ide";
mkdirSync(shots, { recursive: true });
const api = await request.newContext({ baseURL: base });
let browser;
try {
  const registration = await api.post("/api/auth/register", { data: { email: `ide-${Date.now()}@example.com`, password: "local-ui-preview-password" } });
  assert.equal(registration.status(), 201, await registration.text());
  const { token } = await registration.json();
  browser = await chromium.launch({ executablePath: browserPath, headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1050 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(({ token }) => {
    localStorage.setItem("asutp.token", token);
    localStorage.setItem("asutp.plc.ST", JSON.stringify({ source: "PROGRAM Main\nVAR\n    Sensor : BOOL;\n    Count : INT;\nEND_VAR\nCount := Count + 1;\nSensor := NOT Sensor;\nEND_PROGRAM", inputs: [], cycles: 3, cycleMs: 100 }));
    localStorage.setItem("asutp.plc.LD", JSON.stringify({ model: { variables: [{ name: "Start", type: "BOOL", init: "TRUE" }, { name: "Motor", type: "BOOL" }, { name: "Lamp", type: "BOOL" }], rungs: [{ comment: "Пуск двигателя", blocks: [[[{ var: "Start", kind: "no" }]]], coil: { var: "Motor", kind: "out" } }, { comment: "Задержка включения", blocks: [[[{ var: "Motor", kind: "no" }]]], coil: { var: "T1", kind: "ton", pt: "T#100ms" } }, { blocks: [[[{ var: "T1.Q", kind: "no" }]]], coil: { var: "Lamp", kind: "out" } }] }, inputs: [], cycles: 4, cycleMs: 100 }));
    localStorage.setItem("asutp.plc.SFC", JSON.stringify({ model: { variables: [{ name: "Lamp", type: "BOOL" }], steps: [{ name: "Idle", initial: true, actions: [] }, { name: "Work", actions: [{ qualifier: "N", var: "Lamp" }] }], transitions: [{ from: "Idle", to: "Work", condition: "Idle_T >= T#100ms" }] }, inputs: [], cycles: 3, cycleMs: 100 }));
  }, { token });
  await page.goto(`${base}/playground`);
  const ide = page.getByTestId("plc-workbench");
  await ide.waitFor();
  assert.equal(await ide.getByRole("button", { name: /Подключиться к симулятору/ }).count(), 0);
  assert.ok(await ide.getByRole("button", { name: "Запустить симуляцию", exact: true }).isEnabled());
  await ide.getByRole("button", { name: "Собрать проект", exact: true }).click();
  await ide.getByText("Сборка завершена. Ошибок: 0.", { exact: true }).waitFor();
  await ide.screenshot({ path: `${shots}/01-editor-st.png` });
  await ide.getByRole("button", { name: "Один цикл", exact: true }).click();
  await ide.getByTestId("trace-table").waitFor();
  assert.equal(await ide.getByTestId("trace-table").locator("tbody tr").count(), 1);
  await ide.getByRole("button", { name: "Запустить симуляцию", exact: true }).click();
  await ide.getByTestId("trace-table").locator("tbody tr").nth(2).waitFor();
  await ide.getByRole("tab", { name: "Ввод", exact: true }).click();
  assert.equal(await ide.getByLabel("Число циклов").count(), 0);
  await ide.getByLabel("Переменная для записи").selectOption("Count");
  await ide.getByLabel("Новое значение").fill("1000");
  await ide.getByRole("button", { name: "Записать", exact: true }).click();
  await ide.getByText(/Count: запись перед циклом/).waitFor();
  await ide.getByRole("tab", { name: "Трассировка", exact: true }).click();
  await page.waitForFunction(() => {
    const table = document.querySelector('[data-testid="trace-table"]');
    const index = [...(table?.querySelectorAll("th") ?? [])].findIndex((cell) => cell.textContent.trim() === "Count");
    return Number(table?.querySelector("tbody tr:last-child")?.children[index]?.textContent) >= 1001;
  });
  await ide.getByRole("button", { name: "Остановить симуляцию", exact: true }).click();
  await ide.locator('button[aria-label="Запустить симуляцию"]:enabled').waitFor();
  await ide.screenshot({ path: `${shots}/02-monitor-st.png` });

  const sourceEditor = ide.getByRole("region", { name: "Реализация программы" }).locator('.cm-content[contenteditable="true"]');
  await sourceEditor.click(); await page.keyboard.press("ControlOrMeta+End");
  await ide.locator("summary").filter({ hasText: "Вставка" }).click();
  await ide.getByRole("button", { name: "Комментарий", exact: true }).click();
  await sourceEditor.getByText("(* Комментарий *)", { exact: false }).waitFor();
  await ide.getByRole("button", { name: "Отменить изменение", exact: true }).click();
  assert.ok(!(await sourceEditor.textContent()).includes("Комментарий"), "Undo from main toolbar must edit the focused document");
  await sourceEditor.click(); await page.keyboard.press("ControlOrMeta+A"); await page.keyboard.insertText("Count := missing;");
  await page.keyboard.press("F11");
  await ide.getByText("Переменная missing не объявлена", { exact: true }).waitFor();
  await ide.locator('.cm-content [title="Переменная missing не объявлена"]').waitFor();
  await ide.getByRole("button", { name: /Переменная missing не объявлена/ }).click();
  assert.ok(await sourceEditor.evaluate((el) => el === document.activeElement), "Message must focus the source editor");
  await ide.screenshot({ path: `${shots}/08-error-navigation.png` });
  await page.keyboard.press("ControlOrMeta+A"); await page.keyboard.insertText("Count := Count + 1;\nSensor := NOT Sensor;");

  for (const language of ["LD", "FBD", "SFC", "IL"]) {
    await ide.getByRole("tab", { name: language, exact: true }).click();
    if (language === "LD") await ide.screenshot({ path: `${shots}/03-editor-ld.png` });
    await ide.getByRole("button", { name: "Один цикл", exact: true }).click();
    await ide.getByTestId("trace-table").waitFor();
    await page.waitForFunction(() => !document.querySelector('[aria-label="Один цикл"]')?.disabled);
    if (language === "LD" || language === "SFC") {
      await ide.getByRole("button", { name: "Один цикл", exact: true }).click();
      await ide.getByTestId("trace-table").locator("tbody tr").nth(1).waitFor();
      await ide.locator('button[aria-label="Запустить симуляцию"]:enabled').waitFor();
      await ide.screenshot({ path: `${shots}/${language === "LD" ? "04" : "05"}-monitor-${language.toLowerCase()}.png` });
      await ide.getByRole("button", { name: "К редактированию" }).click();
    }
  }
  await ide.getByRole("button", { name: "Конфигурация задачи", exact: true }).click();
  await ide.getByLabel("Время цикла, мс").fill("100");
  await ide.screenshot({ path: `${shots}/06-task.png` });
  await page.setViewportSize({ width: 390, height: 844 });
  await ide.getByRole("tab", { name: "ST", exact: true }).click();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "Mobile must not overflow horizontally");
  await page.screenshot({ path: `${shots}/07-mobile.png`, fullPage: true });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole("tab", { name: "Python", exact: true }).click();
  const python = page.getByRole("region", { name: "Редактор Python" });
  const consolePanel = page.getByRole("region", { name: "Ввод и вывод Python" });
  assert.ok((await python.boundingBox()).x < (await consolePanel.boundingBox()).x);
  await consolePanel.getByRole("tab", { name: "Ввод", exact: true }).click();
  await consolePanel.getByLabel("Стандартный ввод (stdin)").fill("Тест");
  await page.getByRole("button", { name: "Пуск", exact: true }).click();
  await consolePanel.getByText(/Привет, Тест!/).waitFor();
  await page.getByTestId("playground").screenshot({ path: `${shots}/09-python.png` });
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.deepEqual(errors, []);
  console.log(`Playground: all five PLC languages, Python stdin and output, direct run, and mobile layout passed. Screenshots: ${shots}`);
} finally { await browser?.close(); await api.dispose(); }
