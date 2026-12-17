// Редактирование LD в браузере и выполнение получившейся схемы через Docker.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium, request } from "playwright-core";

const base = process.env.E2E_URL ?? "http://localhost:8080";
const api = await request.newContext({ baseURL: base });
let browser;
try {
  const registration = await api.post("/api/auth/register", { data: { email: `ld-editor-${Date.now()}@example.com`, password: "ld-editor-local-test" } });
  assert.equal(registration.status(), 201);
  const { token } = await registration.json();
  browser = await chromium.launch({ executablePath: process.env.E2E_BROWSER ?? "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe", headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript((token) => localStorage.setItem("asutp.token", token), token);
  await page.goto(`${base}/playground`);
  await page.getByRole("tab", { name: "ПЛК · МЭК 61131-3" }).click();
  await page.getByRole("tab", { name: "LD", exact: true }).click();
  const workbench = page.getByTestId("plc-workbench"), ld = page.getByTestId("ld-editor");
  await ld.getByRole("button", { name: /^Контакт Stop,/ }).click();
  assert.equal(await ld.getByLabel("Тип элемента").inputValue(), "nc");
  await ld.getByRole("button", { name: "Вставить контакт: Нормально открытый" }).click();
  await ld.getByLabel("Имя элемента на схеме").fill("Permit");
  await ld.getByLabel("Имя элемента на схеме").press("Enter");
  const declarations = workbench.locator('[data-editor-label="Объявления LD"] .cm-content');
  assert.ok((await declarations.textContent()).includes("Permit : BOOL;"));

  await ld.getByRole("button", { name: /^Контакт Start,/ }).click({ button: "right" });
  await ld.getByRole("menuitem", { name: "Параллельная ветвь", exact: true }).click();
  await ld.getByLabel("Имя элемента на схеме").fill("Manual");
  await ld.getByLabel("Имя элемента на схеме").press("Enter");
  assert.ok((await declarations.textContent()).includes("Manual : BOOL;"));
  await ld.getByRole("button", { name: /^Контакт Manual,/ }).dblclick();
  await ld.getByLabel("Имя элемента на схеме").fill("ManualMode");
  await ld.getByLabel("Имя элемента на схеме").press("Enter");
  assert.ok((await declarations.textContent()).includes("ManualMode : BOOL;"));
  await ld.getByRole("button", { name: "Добавить катушку (Ctrl+L)" }).click();
  await ld.getByLabel("Имя элемента на схеме").fill("Alarm");
  await ld.getByLabel("Имя элемента на схеме").press("Enter");
  assert.ok((await declarations.textContent()).includes("Alarm : BOOL;"));
  await ld.getByLabel("Тип элемента").selectOption("set");
  await ld.getByRole("button", { name: "Установка (S) Alarm", exact: true }).waitFor();

  await ld.getByRole("button", { name: /^Контакт Permit,/ }).scrollIntoViewIfNeeded();
  await ld.getByRole("button", { name: /^Контакт Start,/ }).scrollIntoViewIfNeeded();
  const source = await ld.getByRole("button", { name: /^Контакт Permit,/ }).boundingBox();
  const destination = await ld.getByRole("button", { name: /^Контакт Start,/ }).boundingBox();
  await page.mouse.move(source.x + source.width / 2, source.y + source.height / 2);
  await page.mouse.down();
  await page.mouse.move(destination.x + destination.width / 2, destination.y + destination.height / 2, { steps: 15 });
  await page.mouse.up();
  const movedNames = await page.evaluate(() => JSON.parse(localStorage.getItem("asutp.plc.LD")).model.rungs[0].blocks[1][0].map((item) => item.var));
  assert.deepEqual(movedNames, ["Permit", "Start"]);
  await ld.getByRole("button", { name: "Отменить (Ctrl+Z)" }).click();
  await ld.getByRole("button", { name: "Повторить (Ctrl+Y)" }).click();

  await ld.getByLabel("Добавить функциональный блок").selectOption("ctud");
  const block = ld.getByTestId("ld-block-CTUD");
  for (const pin of ["CU", "CD", "R", "LD", "PV", "QU", "QD", "CV"]) await block.getByText(pin, { exact: true }).waitFor();
  await ld.getByLabel("Вход PV").fill("2");
  await ld.getByLabel("Масштаб LD").selectOption("0.75");
  assert.ok(await ld.getByTestId("ld-canvas").evaluate((element) => Number(element.getAttribute("width")) < 760));
  await ld.getByLabel("Масштаб LD").selectOption("1");
  assert.equal(await ld.getByTestId("ld-canvas").locator("circle").count(), 0);
  const declarationText = await declarations.innerText();
  await declarations.click();
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.insertText(declarationText.replace("Permit : BOOL;", "Permit : BOOL := TRUE;"));
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("asutp.plc.LD")));
  assert.ok(stored.model.declarations.includes("Permit : BOOL := TRUE;"));
  assert.ok(stored.model.declarations.includes("C1 : CTUD;"));
  await workbench.getByRole("button", { name: "Запустить симуляцию" }).click();
  await workbench.getByTestId("trace-table").locator("tbody tr").nth(8).waitFor();
  await workbench.getByRole("button", { name: "Остановить симуляцию" }).click();
  await page.waitForFunction(() => !document.querySelector('[aria-label="Запустить симуляцию"]')?.disabled);
  assert.ok(await workbench.getByTestId("trace-table").locator("tbody tr").count() >= 9);
  const motorColumn = await workbench.getByTestId("trace-table").locator("th").allTextContents();
  const motorValue = await workbench.getByTestId("trace-table").locator("tbody tr").nth(2).locator("td").nth(motorColumn.findIndex((name) => name.trim() === "Motor")).textContent();
  assert.equal(motorValue, "TRUE");
  if (process.env.E2E_SHOTS) {
    mkdirSync(process.env.E2E_SHOTS, { recursive: true });
    await page.screenshot({ path: `${process.env.E2E_SHOTS}/ld-editor.png`, fullPage: true });
  }
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/ld-editor-mobile.png`, fullPage: true });
  assert.deepEqual(errors, []);
  console.log("LD: вставка, ветвление, катушки, блоки, перенос, undo/redo и выполнение схемы прошли.");
} finally {
  await browser?.close();
  await api.dispose();
}
