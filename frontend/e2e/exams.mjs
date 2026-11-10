// Сквозная проверка раздела «Экзамены» в настоящем браузере (Edge/Chrome через playwright-core).
//
// Запуск (бэкенд на :8000 с загруженными курсами, фронтенд на :5173):
//   node e2e/exams.mjs
//   PowerShell: $env:E2E_EXAM_COURSE="exam-networks"; node e2e/exams.mjs
//
// 1) Список экзаменов → курс ТАУ → тест по первому вопросу: свободная навигация, смена ответа, завершение, разбор.
// 2) «Повторить ошибки» — попытка только из ошибок.
// 3) Итоговый тест на время: таймер, завершение с неотвеченными вопросами, «Что повторить».
// 4) Выход из теста с подтверждением; вид на телефоне.
import { chromium } from "playwright-core";
import { mkdirSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const BASE = process.env.E2E_URL ?? "http://127.0.0.1:5173";
const SHOTS = process.env.E2E_SHOTS ?? join(here, "shots");
const BROWSER = process.env.E2E_BROWSER ?? "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const COURSE = process.env.E2E_EXAM_COURSE ?? "exam-tau";
mkdirSync(SHOTS, { recursive: true });

// Ответы берём из контент-файлов курса: prompt → задания с таким условием.
const contentDir = join(here, "..", "..", "backend", "content", COURSE);
const courseMeta = JSON.parse(readFileSync(join(contentDir, "course.json"), "utf8"));
let testCount = 0;
const byPrompt = new Map();
for (const file of readdirSync(contentDir).filter((f) => f.endsWith(".json") && f !== "course.json")) {
  for (const lesson of JSON.parse(readFileSync(join(contentDir, file), "utf8")).lessons) {
    testCount++;
    for (const ex of lesson.exercises) byPrompt.set(ex.prompt, [...(byPrompt.get(ex.prompt) ?? []), ex]);
  }
}

let failures = 0;
function check(cond, message) {
  if (cond) console.log("  ✓", message);
  else {
    failures++;
    console.log("  ✗ ПРОВАЛ:", message);
  }
}

const T = (id) => `[data-testid="${id}"]`;
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const option = (page, container, text) =>
  page
    .locator(`${container} button`)
    .filter({ has: page.locator("[data-option-text]", { hasText: new RegExp(`^${esc(text)}$`) }) })
    .first();

/** Отвечает на текущий вопрос плеера: верно или (wrong) неверно. */
async function answerCurrent(page, wrong = false) {
  const prompt = (await page.locator(T("exercise-prompt")).innerText()).trim();
  const candidates = byPrompt.get(prompt) ?? [];
  if (candidates.length === 0) throw new Error(`Нет задания в контенте: ${prompt}`);
  const ex = candidates[0];
  if (ex.type === "choice") {
    const pick = wrong ? ex.options.find((_, i) => i !== ex.correct) : ex.options[ex.correct];
    await option(page, T("options"), pick).click();
  } else if (ex.type === "matching") {
    const pairs = wrong ? ex.pairs.map(([l], i) => [l, ex.pairs[(i + 1) % ex.pairs.length][1]]) : ex.pairs;
    for (const [left, right] of pairs) {
      await option(page, T("matching-left"), left).click();
      await option(page, T("matching-right"), right).click();
    }
  }
  return ex;
}

const shot = (page, name) => page.screenshot({ path: join(SHOTS, `${COURSE}-${name}.png`), fullPage: true });

const browser = await chromium.launch({ executablePath: BROWSER, headless: true });
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: "ru-RU" });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));

  // Регистрация через API и вход по токену.
  await page.goto(BASE);
  const email = `exam${Date.now()}@example.com`;
  await page.evaluate(async (email) => {
    const r = await fetch("/api/auth/register", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password: "password123" }) });
    localStorage.setItem("asutp.token", (await r.json()).token);
  }, email);

  console.log("Список экзаменов и курс");
  await page.goto(`${BASE}/exams`);
  await page.locator(T("exam-course-card")).first().waitFor();
  const card = page.locator(`${T("exam-course-card")}[data-course="${COURSE}"]`);
  check((await card.count()) === 1, `карточка «${courseMeta.title}» в разделе «Экзамены»`);
  await shot(page, "1-list");
  await card.getByRole("link", { name: /Открыть тесты/ }).click();
  await page.locator(T("exam-course")).waitFor();
  check((await page.locator(T("exam-test")).count()) === testCount, `${testCount} тестов в курсе`);
  check((await page.locator(T("exam-final")).count()) === 2, "два итоговых теста");
  await shot(page, "2-course");

  console.log("Тест по вопросу 1");
  await page.locator(T("exam-test")).first().click();
  await page.locator(T("exam-player")).waitFor();
  const total = await page.locator(T("question-number")).count();
  check(total >= 6, `в тесте ${total} вопросов`);
  await shot(page, "3-player");

  // Первый вопрос — неверно, остальные верно; затем возвращаемся к первому и проверяем, что выбор сохранился.
  const first = await answerCurrent(page, true);
  for (let i = 1; i < total; i++) {
    await page.getByRole("button", { name: "Далее" }).click();
    await answerCurrent(page);
  }
  await page.locator(T("question-number")).first().click();
  if (first.type === "choice") {
    const wrongText = first.options.find((_, i) => i !== first.correct);
    check((await option(page, T("options"), wrongText).getAttribute("aria-checked")) === "true", "при возврате к вопросу виден ранее выбранный ответ");
  }
  check((await page.locator(`${T("question-number")}[data-answered="true"]`).count()) === total, "все номера отмечены как отвеченные");
  check((await page.locator(T("answered")).innerText()).includes(`${total} из ${total}`), "счётчик «Отвечено N из N»");

  await page.getByRole("button", { name: "Завершить тест" }).click();
  await page.locator(T("exam-result")).waitFor();
  const score = Math.floor(((total - 1) * 100) / total);
  check((await page.locator(T("score")).innerText()).includes(`${score} %`), `результат ${score} %`);
  check((await page.locator(`${T("review-item")}[data-correct="false"]`).count()) === 1, "в разборе одна ошибка");
  check((await page.locator(T("review-item")).count()) === total, "в разборе все вопросы подряд");
  await shot(page, "4-result");

  console.log("Повтор ошибок");
  await page.getByRole("button", { name: /Повторить ошибки/ }).click();
  await page.locator(T("exam-player")).waitFor();
  check((await page.locator(T("question-number")).count()) === 1, "в повторе только ошибочный вопрос");
  await answerCurrent(page);
  await page.getByRole("button", { name: "Завершить тест" }).click();
  await page.locator(T("exam-result")).waitFor();
  check((await page.locator(T("xp-note")).innerText()).includes("работу над ошибками"), "за повтор ошибок XP не начисляется");

  console.log("Итоговый тест на время");
  await page.getByRole("link", { name: "К тестам предмета" }).click();
  await page.locator(T("exam-course")).waitFor();
  check((await page.locator(`${T("exam-test")}[data-passed="true"]`).count()) === (score >= 80 ? 1 : 0), "статус первого теста на странице курса");
  await page.locator(T("exam-final")).nth(1).getByRole("button").click();
  await page.locator(T("exam-player")).waitFor();
  check((await page.locator(T("question-number")).count()) === 20, "20 вопросов");
  check(/^(19|20):\d\d$/.test((await page.locator(T("timer")).innerText()).trim()), "таймер идёт от 20 минут");
  await answerCurrent(page);
  await page.getByRole("button", { name: "Завершить тест" }).click();
  check(await page.getByText(/Без ответа 19 вопросов/).isVisible(), "предупреждение о неотвеченных вопросах");
  await page.getByRole("button", { name: "Завершить", exact: true }).click();
  await page.locator(T("exam-result")).waitFor();
  check(await page.locator(T("weak-topics")).isVisible(), "блок «Что повторить» в итоговом тесте");
  await shot(page, "5-timed-result");

  console.log("Выход из теста и телефон");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("link", { name: "К тестам предмета" }).click();
  await page.locator(T("exam-course")).waitFor();
  await shot(page, "6-course-mobile");
  await page.locator(T("exam-final")).first().getByRole("button").click();
  await page.locator(T("exam-player")).waitFor();
  await shot(page, "7-player-mobile");
  await page.getByRole("button", { name: "Выйти из теста" }).click();
  await page.getByRole("button", { name: "Выйти", exact: true }).click();
  await page.locator(T("exam-course")).waitFor();
  check(true, "выход из теста возвращает на страницу курса");
  const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  check(scrollWidth <= 390, `на телефоне нет горизонтальной прокрутки (${scrollWidth}px)`);

  check(errors.length === 0, `нет ошибок JavaScript${errors.length ? `: ${errors.join("; ")}` : ""}`);
} finally {
  await browser.close();
}

console.log(failures ? `\nПровалов: ${failures}` : "\nВсе проверки пройдены");
process.exit(failures ? 1 : 0);
