import assert from "node:assert/strict";
import { chromium, request } from "playwright-core";

const base = process.env.E2E_URL ?? "http://127.0.0.1:5173";
const api = await request.newContext({ baseURL: base });
const source = `FUNCTION_BLOCK Counter
VAR_INPUT
    Enable : BOOL;
END_VAR
VAR_OUTPUT
    Q : BOOL;
    Count : DINT;
END_VAR
VAR
    Total : DINT;
END_VAR
IF Enable THEN Total := Total + 1; END_IF;
Q := Enable;
Count := Total;
END_FUNCTION_BLOCK`;
let browser;
try {
  const registration = await api.post("/api/auth/register", { data: { email: `custom-fb-${Date.now()}@example.com`, password: "custom-block-browser-test" } });
  assert.equal(registration.status(), 201, await registration.text());
  const { token } = await registration.json();
  browser = await chromium.launch({ executablePath: process.env.E2E_BROWSER ?? "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe", headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript((token) => {
    localStorage.setItem("asutp.token", token);
    if (!localStorage.getItem("asutp.plc.FBD")) localStorage.setItem("asutp.plc.FBD", JSON.stringify({ inputs: [], cycles: 20, cycleMs: 100, model: { variables: [], networks: [] } }));
  }, token);
  await page.goto(`${base}/playground`);
  const ide = page.getByTestId("plc-workbench");
  await ide.getByRole("tab", { name: "FBD", exact: true }).click();
  const editor = ide.getByTestId("fbd-editor");
  await editor.getByRole("button", { name: "Сеть", exact: true }).click();
  await editor.getByRole("button", { name: "Создать функциональный блок", exact: true }).click();
  const code = page.locator('[data-editor-label="Код пользовательского блока"] .cm-content');
  const replaceCode = async (text) => { await code.click(); await page.keyboard.press("ControlOrMeta+A"); await page.keyboard.insertText(text); };
  await replaceCode(source.replace("Q := Enable;", "Q := Missing;"));
  await page.getByRole("button", { name: "Проверить и сохранить блок", exact: true }).click();
  await page.getByRole("alert").filter({ hasText: "Missing" }).waitFor();
  await replaceCode(source);
  await page.getByRole("button", { name: "Проверить и сохранить блок", exact: true }).click();
  await page.getByText("Блок сохранён и доступен в библиотеке FBD.", { exact: true }).waitFor();
  await page.keyboard.press("Escape");
  await editor.getByRole("button", { name: "Заменить блок", exact: true }).click();
  await page.getByLabel("Найти блок FBD").fill("COUNTER");
  await page.getByRole("button", { name: "Выбрать блок COUNTER", exact: true }).click();
  const model = await page.evaluate(() => JSON.parse(localStorage.getItem("asutp.plc.FBD")).model);
  assert.equal(model.functionBlocks[0].source, source);
  assert.equal(model.networks[0].expr.type, "COUNTER");
  const instance = model.networks[0].expr.instance;
  const step = async () => {
    await ide.getByRole("button", { name: "Один цикл", exact: true }).click();
    await ide.getByTestId("trace-table").waitFor();
    await page.waitForFunction(() => !document.querySelector('[aria-label="Один цикл"]')?.disabled);
  };
  const cell = async (name) => {
    const headers = await ide.getByTestId("trace-table").locator("th").allTextContents();
    return ide.getByTestId("trace-table").locator("tbody tr:last-child td").nth(headers.findIndex((header) => header.trim() === name)).textContent();
  };
  await step();
  assert.equal(await cell(`${instance}.Count`), "0");
  await ide.getByLabel("Переменная для записи").selectOption("Input1");
  await ide.getByLabel("Новое значение").selectOption("TRUE");
  await ide.getByRole("button", { name: "Записать", exact: true }).click();
  await ide.getByText(/Input1: запись перед циклом/).waitFor();
  await step(); assert.equal(await cell(`${instance}.Count`), "1");
  await step(); assert.equal(await cell(`${instance}.Count`), "2");
  await ide.getByRole("button", { name: "К редактированию", exact: true }).click();
  await editor.getByRole("button", { name: "Редактировать реализацию блока", exact: true }).click();
  await replaceCode(source.replace("Total + 1", "Total + 2"));
  await page.getByRole("button", { name: "Проверить и сохранить блок", exact: true }).click();
  await page.getByText("Блок сохранён и доступен в библиотеке FBD.", { exact: true }).waitFor();
  await page.keyboard.press("Escape");

  await ide.locator("summary").filter({ hasText: "Файл" }).click();
  const downloaded = page.waitForEvent("download");
  await ide.getByRole("button", { name: "Скачать проект…", exact: true }).click();
  const download = await downloaded;
  const stream = await download.createReadStream(); const chunks = [];
  for await (const chunk of stream) chunks.push(chunk);
  const exported = JSON.parse(Buffer.concat(chunks).toString());
  assert.ok(exported.drafts.FBD.model.functionBlocks[0].source.includes("Total + 2"));
  await ide.getByLabel("Файл проекта").setInputFiles({ name: "custom.plc.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(exported)) });
  await page.reload(); await ide.getByRole("tab", { name: "FBD", exact: true }).click();
  await editor.getByRole("button", { name: "Мои блоки (1)", exact: true }).waitFor();
  await step();
  assert.equal(await cell(`${instance}.Count`), "0");
  await ide.getByLabel("Переменная для записи").selectOption("Input1");
  await ide.getByLabel("Новое значение").selectOption("TRUE");
  await ide.getByRole("button", { name: "Записать", exact: true }).click();
  await ide.getByText(/Input1: запись перед циклом/).waitFor();
  await step(); assert.equal(await cell(`${instance}.Count`), "2");
  assert.deepEqual(errors, []);
  console.log("Custom FBD blocks: ST validation, library insertion, persistent state, source editing, project export/import and reload passed.");
} finally { await browser?.close(); await api.dispose(); }
