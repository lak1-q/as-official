// Проверка полного интерфейса с подменой API, без ключа и расходования квоты внешнего ИИ.
// Сначала запустите npm run dev; затем node e2e/assistant.mjs.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright-core";

const base = process.env.E2E_URL ?? "http://127.0.0.1:5173";
const browser = await chromium.launch({
  executablePath: process.env.E2E_BROWSER ?? "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  headless: true,
});
const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
await context.addInitScript(() => localStorage.setItem("asutp.token", "assistant-e2e"));
let saved = null;
let configured = true;
const errors = [];
const fixture = {
  id: 1, topic: "ПИД-регулятор", title: "Как работает ПИД-регулятор", created_at: "2026-11-12T10:00:00Z", completed: false,
  summary: [
    { heading: "Что делает регулятор", body: "Регулятор уменьшает ошибку между заданием и измеренным значением. Он сочетает пропорциональную, интегральную и дифференциальную составляющие.", source_ids: ["exercise:1"] },
    { heading: "Три составляющие", body: "Пропорциональная часть реагирует на текущую ошибку. Интегральная учитывает её накопление во времени. Дифференциальная реагирует на скорость изменения ошибки.", source_ids: ["web:1"] },
  ],
  questions: Array.from({ length: 5 }, (_, i) => ({ prompt: `Какую величину учитывает интегральная составляющая? (вопрос ${i + 1})`, options: ["Накопленную ошибку", "Только текущее значение", "Только скорость изменения", "Только задание"], source_ids: ["web:1"] })),
  sources: [{ id: "exercise:1", kind: "local", title: "Теория автоматического управления · Регуляторы", url: "/courses/2" },
    { id: "web:1", kind: "web", title: "Учебный источник: ПИД-регулирование", url: "https://example.edu/pid" }],
  review: null,
};

await context.route("**/api/**", async (route) => {
  const request = route.request();
  const path = new URL(request.url()).pathname;
  const reply = (data, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(data) });
  if (path === "/api/me") return reply({ id: 1, email: "test@example.com", is_admin: true, current_course_id: 1, daily_goal_minutes: 10, reminder_enabled: false, reminder_time: "19:00", timezone: "Europe/Moscow" });
  if (path === "/api/assistant/status") return reply({ configured });
  if (path === "/api/assistant/materials" && request.method() === "GET") return reply({ items: saved ? [saved] : [], next_before: null });
  if (path === "/api/assistant/materials" && request.method() === "POST") {
    assert.match(request.headers()["content-type"], /charset=utf-8/i);
    assert.equal([...request.postData()].every((character) => character.charCodeAt(0) < 128), true);
    if (request.postDataJSON().topic === "Расскажи анекдот") return reply({ detail: "Помощник работает только с учебными темами." }, 422);
    await new Promise((resolve) => setTimeout(resolve, 150));
    saved = structuredClone(fixture);
    saved.topic = request.postDataJSON().topic;
    return reply(saved, 201);
  }
  if (path === "/api/assistant/materials/1/quiz") {
    const answers = request.postDataJSON().answers;
    saved = { ...saved, completed: true, questions: saved.questions.map((question) => ({ ...question, correct_index: 0, explanation: "Интегральная часть учитывает накопленную ошибку." })), review: { answers, correct: answers.filter((answer) => answer === 0).length, total: 5 } };
    return reply(saved);
  }
  if (path === "/api/assistant/materials/1") return reply(saved);
  return reply({ detail: `Unexpected test request: ${path}` }, 404);
});

try {
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`${base}/assistant`);
  await page.getByText("Здесь появятся ваши конспекты", { exact: false }).waitFor();
  assert.equal(await page.getByRole("link", { name: "ИИ-помощник" }).count(), 1);
  const input = page.getByLabel("Что хотите изучить?");
  await input.fill("Расскажи анекдот");
  await page.getByRole("button", { name: "Создать конспект и тест" }).click();
  await page.getByRole("alert").filter({ hasText: "только с учебными темами" }).waitFor();
  const russianTopic = 'ПИД-регулятор: ёмкость, "ошибка" и обратная связь ⚙️';
  await input.fill(russianTopic);
  await page.getByRole("button", { name: "Создать конспект и тест" }).click();
  await page.getByRole("heading", { name: fixture.title }).waitFor();
  await page.getByText(`Запрос: ${russianTopic}`, { exact: true }).waitFor();
  assert.equal(saved.topic, russianTopic);
  assert.equal(await page.getByRole("radio").count(), 20);
  assert.equal(await page.getByRole("button", { name: "Проверить ответы" }).isEnabled(), false);
  const groups = page.getByRole("group");
  for (let i = 0; i < 5; i++) await groups.nth(i).getByRole("radio", { name: "Накопленную ошибку" }).check();
  await page.getByRole("button", { name: "Проверить ответы" }).click();
  await page.getByText("Верно 5 из 5", { exact: true }).waitFor();
  mkdirSync("e2e/shots", { recursive: true });
  await page.screenshot({ path: "e2e/shots/assistant-desktop.png", fullPage: true });
  await page.reload();
  await page.getByRole("button", { name: /Как работает ПИД-регулятор/ }).click();
  await page.getByText("Верно 5 из 5", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Пройти ещё раз" }).click();
  assert.equal(await page.getByRole("radio", { checked: true }).count(), 0);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: "e2e/shots/assistant-mobile.png", fullPage: true });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, "Mobile page should not overflow horizontally");
  configured = false;
  await page.reload();
  await page.getByText("ИИ-помощник пока не настроен.", { exact: false }).waitFor();
  assert.equal(await page.getByRole("button", { name: "Создать конспект и тест" }).isEnabled(), false);
  await page.getByRole("button", { name: /Как работает ПИД-регулятор/ }).click();
  await page.getByRole("heading", { name: fixture.title }).waitFor();
  assert.deepEqual(errors, []);
  console.log("PASS: generation, educational rejection, quiz, persistent history, sources, mobile layout, unconfigured state");
} finally {
  await browser.close();
}
