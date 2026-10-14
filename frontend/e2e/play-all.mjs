// Сквозная проверка в настоящем браузере (Edge через playwright-core).
//
// Запуск (бэкенд на :8000 с загруженным курсом, фронтенд на :5173):
//   node e2e/play-all.mjs
//
// 1) Регистрируется и проходит все уроки через интерфейс, решая каждое задание по контент-файлам.
// 2) Проверяет сценарий «закончились сердца».
// 3) Проверяет доступ и работу админки.
import { chromium } from "playwright-core";
import { mkdirSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const BASE = process.env.E2E_URL ?? "http://127.0.0.1:5173";
const SHOTS = process.env.E2E_SHOTS ?? join(here, "shots");
const EDGE = process.env.E2E_BROWSER ?? "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
mkdirSync(SHOTS, { recursive: true });

const contentDir = join(here, "..", "..", "backend", "content");
const sections = readdirSync(contentDir)
  .filter((f) => f.endsWith(".json"))
  .sort()
  .map((f) => JSON.parse(readFileSync(join(contentDir, f), "utf8")));
const lessons = sections.flatMap((s) => s.lessons.map((l) => ({ ...l, section: s })));

let failures = 0;
const log = (...a) => console.log(...a);
function check(cond, message) {
  if (cond) log("  ✓", message);
  else {
    failures++;
    log("  ✗ ПРОВАЛ:", message);
  }
}

// ---------------------------------------------------------------- решение заданий через UI

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// У вариантов с номером текст кнопки = «номер + текст» («1» + «0 бар» = «10 бар»), поэтому ищем по внутреннему span.
const keyed = (page, container, text) =>
  page
    .locator(`${container} button`)
    .filter({ has: page.locator("span:not(.option-key)", { hasText: new RegExp(`^${esc(text)}$`) }) })
    .first();
const plain = (page, container, text) => page.locator(container).getByText(text, { exact: true }).first();

async function answer(page, ex, wrong = false) {
  switch (ex.type) {
    case "choice": {
      const options = ex.options;
      const pick = wrong ? options.find((_, i) => i !== ex.correct) : options[ex.correct];
      await keyed(page, ".options", pick).click();
      break;
    }
    case "matching": {
      const pairs = ex.pairs;
      for (let i = 0; i < pairs.length; i++) {
        const right = wrong ? pairs[(i + 1) % pairs.length][1] : pairs[i][1];
        await page.locator(".matching-col").nth(0).getByText(pairs[i][0], { exact: true }).click();
        await page.locator(".matching-col").nth(1).getByText(right, { exact: true }).click();
      }
      break;
    }
    case "ordering": {
      const items = wrong ? [...ex.items].reverse() : ex.items;
      for (const item of items) await plain(page, ".ordering-pool", item).click();
      break;
    }
    case "build_scheme": {
      const elementIds = ex.elements.map((e) => e.id);
      for (const [slot, element] of Object.entries(ex.answer)) {
        const chosen = wrong ? elementIds.find((id) => id !== element) : element;
        await page.locator(`button[data-element="${chosen}"]`).click();
        await page.locator(`g[data-slot="${slot}"]`).click();
      }
      break;
    }
    case "find_error": {
      if (ex.items) {
        const index = wrong ? (ex.error + 1) % ex.items.length : ex.error;
        await keyed(page, ".options", ex.items[index]).click();
      } else {
        const slots = Object.keys(ex.filled);
        const target = wrong ? slots.find((s) => s !== ex.error) : ex.error;
        await page.locator(`g[data-slot="${target}"]`).click();
      }
      break;
    }
    default:
      throw new Error(`неизвестный тип ${ex.type}`);
  }
}

async function register(browser, email, viewport = { width: 390, height: 844 }) {
  // reducedMotion: пульсирующий узел текущего урока иначе считается «нестабильным» и мешает кликам
  const context = await browser.newContext({ viewport, locale: "ru-RU", timezoneId: "Europe/Moscow", reducedMotion: "reduce" });
  const page = await context.newPage();
  page.on("pageerror", (e) => {
    failures++;
    log("  ✗ Ошибка в браузере:", e.message);
  });
  await page.goto(BASE);
  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Пароль").fill("password123");
  await page.getByRole("button", { name: "Начать обучение" }).click();
  // Повторный запуск: если пользователь уже есть (например, админ), входим вместо регистрации.
  const outcome = await Promise.race([
    page.waitForSelector(".path").then(() => "ok"),
    page.getByRole("alert").waitFor().then(() => "exists"),
  ]);
  if (outcome === "exists") {
    await page.getByRole("tab", { name: "Вход" }).click();
    await page.getByRole("button", { name: "Войти" }).click();
    await page.waitForSelector(".path");
  }
  return { context, page };
}

async function openNextLesson(page) {
  await page.locator('.node[data-state="available"]').first().click();
  await page.getByRole("button", { name: /^(Начать|Повторить)$/ }).click();
  await page.waitForSelector(".exercise");
}

// ---------------------------------------------------------------- сценарии

const browser = await chromium.launch({ executablePath: EDGE, headless: true });
const stamp = Date.now();
const SECTION_NO = 100 + (stamp % 800); // уникальный номер раздела для повторных запусков

try {
  // ===== 1. Полное прохождение курса
  log("\n[1] Регистрация и прохождение всех уроков");
  const { context, page } = await register(browser, `student${stamp}@example.com`);
  check(await page.locator(".path-section").count() === 6, "на пути 6 разделов");
  check(await page.locator(".node").count() === 18, "на пути 18 уроков");
  check((await page.locator('.node[data-state="available"]').count()) === 1, "доступен только первый урок");
  await page.screenshot({ path: join(SHOTS, "01-path.png") });

  let answered = 0;
  let shotTypes = new Set();
  for (const [lessonIndex, lesson] of lessons.entries()) {
    await openNextLesson(page);
    const total = lesson.exercises.length;
    for (let i = 0; i < total; i++) {
      const prompt = (await page.locator(".exercise-prompt").innerText()).trim();
      const ex = lesson.exercises.find((e) => e.prompt === prompt);
      if (!ex) throw new Error(`Урок ${lessonIndex + 1}: задание «${prompt}» не найдено в контенте`);
      await answer(page, ex);
      if (ex.type === "build_scheme" && !shotTypes.has("build_before")) {
        shotTypes.add("build_before");
        await page.screenshot({ path: join(SHOTS, "02-build_scheme-filled.png"), fullPage: true });
      }
      await page.getByRole("button", { name: "Проверить", exact: true }).click();
      try {
        await page.getByText("Верно!").waitFor({ timeout: 5000 });
      } catch (error) {
        const feedback = await page.locator(".lesson-foot").innerText().catch(() => "");
        await page.screenshot({ path: join(SHOTS, "fail.png"), fullPage: true });
        throw new Error(`Задание не засчитано: «${prompt}» (${ex.type}). Ответ интерфейса: ${feedback.replace(/\s+/g, " ")}\n${error.message}`);
      }
      answered++;
      const shotKey = ex.type === "find_error" && !ex.items ? "find_error_scheme" : ex.type;
      if (!shotTypes.has(shotKey)) {
        shotTypes.add(shotKey);
        await page.screenshot({ path: join(SHOTS, `02-${shotKey}-correct.png`), fullPage: true });
      }
      await page.getByRole("button", { name: "Продолжить", exact: true }).click();
    }
    await page.getByTestId("lesson-done").waitFor({ timeout: 5000 });
    if (lessonIndex === 0) await page.screenshot({ path: join(SHOTS, "03-lesson-done.png") });
    await page.getByRole("button", { name: "Продолжить", exact: true }).click();
    await page.waitForSelector(".path");
    process.stdout.write(`  урок ${lessonIndex + 1}/${lessons.length} «${lesson.title}» ✓\r`);
  }
  log("");
  check(answered === lessons.reduce((n, l) => n + l.exercises.length, 0), `решено заданий: ${answered}`);
  check((await page.locator('.node[data-state="completed"]').count()) === 18, "все 18 уроков отмечены пройденными");
  check((await page.getByTestId("streak").innerText()).includes("1"), "серия дней = 1");
  await page.screenshot({ path: join(SHOTS, "04-path-done.png"), fullPage: true });

  await page.getByRole("link", { name: /Прогресс/ }).click();
  await page.waitForSelector(".cards");
  check((await page.locator(".card").first().innerText()).includes("⚡"), "экран прогресса открывается");
  const accuracyTexts = await page.locator(".accuracy-head strong").allInnerTexts();
  check(accuracyTexts.length === 6 && accuracyTexts.every((t) => t === "100%"), `точность по разделам: ${accuracyTexts.join(", ")}`);
  await page.screenshot({ path: join(SHOTS, "05-progress.png"), fullPage: true });

  await page.getByRole("link", { name: /Настройки/ }).click();
  await page.getByRole("button", { name: "15 мин" }).click();
  await page.getByText("Сохранено").waitFor();
  check(true, "настройки сохраняются");
  await page.screenshot({ path: join(SHOTS, "06-settings.png") });

  // сессия сохраняется при перезагрузке
  await page.reload();
  await page.waitForSelector(".content");
  check(!page.url().includes("/login"), "после перезагрузки пользователь остаётся в аккаунте");
  await context.close();

  // ===== 2. Сердца
  log("\n[2] Три ошибки подряд — урок проваливается");
  const second = await register(browser, `loser${stamp}@example.com`);
  const sp = second.page;
  await openNextLesson(sp);
  const first = lessons[0];
  const heartsText = async () => (await sp.locator(".hearts").getAttribute("data-hearts"));
  check((await heartsText()) === "3", "в начале урока 3 сердца");
  for (let attempt = 1; attempt <= 3; attempt++) {
    const prompt = (await sp.locator(".exercise-prompt").innerText()).trim();
    const ex = first.exercises.find((e) => e.prompt === prompt);
    await answer(sp, ex, true);
    await sp.getByRole("button", { name: "Проверить", exact: true }).click();
    await sp.getByText("Неверно").waitFor({ timeout: 5000 });
    check(await sp.getByText("Правильный ответ:").isVisible(), `попытка ${attempt}: показан правильный ответ`);
    if (attempt === 1) await sp.screenshot({ path: join(SHOTS, "07-wrong.png") });
    await sp.getByRole("button", { name: /^(Продолжить|Дальше)$/ }).click();
    if (attempt < 3) check((await heartsText()) === String(3 - attempt), `осталось сердец: ${3 - attempt}`);
  }
  await sp.getByText("Сердца закончились").waitFor({ timeout: 5000 });
  check(true, "после третьей ошибки показан экран «Сердца закончились»");
  await sp.screenshot({ path: join(SHOTS, "08-failed.png") });
  await sp.getByRole("button", { name: "Попробовать заново" }).click();
  await sp.waitForSelector(".exercise");
  check((await heartsText()) === "3", "после повторного старта снова 3 сердца");
  await second.context.close();

  // ===== 3. Админка
  log("\n[3] Админка");
  const regular = await register(browser, `plain${stamp}@example.com`);
  check((await regular.page.getByRole("link", { name: /Админка/ }).count()) === 0, "обычному пользователю админка не показывается");
  await regular.page.goto(`${BASE}/admin`);
  await regular.page.waitForSelector(".path");
  check(!regular.page.url().includes("/admin"), "переход на /admin перенаправляет обычного пользователя");
  await regular.context.close();

  const admin = await register(browser, "admin@example.com", { width: 1200, height: 900 });
  const ap = admin.page;
  await ap.getByRole("link", { name: /Админка/ }).click();
  await ap.waitForSelector(".admin-section");
  check((await ap.locator(".admin-section", { hasNotText: "Раздел для проверки" }).count()) === 6, "в админке 6 разделов курса");
  await ap.screenshot({ path: join(SHOTS, "09-admin.png"), fullPage: true });

  await ap.getByRole("tab", { name: "Метрики" }).click();
  await ap.getByText("Первый урок").first().waitFor();
  check(true, "вкладка метрик открывается");
  await ap.screenshot({ path: join(SHOTS, "10-metrics.png"), fullPage: true });
  await ap.getByRole("tab", { name: "Контент" }).click();

  await ap.getByLabel("Название раздела").fill("Раздел для проверки");
  await ap.getByLabel("Номер раздела").fill(String(SECTION_NO));
  await ap.getByRole("button", { name: "Добавить раздел" }).click();
  await ap.getByText(`${SECTION_NO}. Раздел для проверки`).waitFor();
  const newSection = ap.locator(".admin-section", { hasText: `${SECTION_NO}. Раздел для проверки` });
  await newSection.getByLabel("Номер урока").fill("1");
  await newSection.getByLabel("Название урока").fill("Тестовый урок");
  await newSection.getByRole("button", { name: "Добавить урок" }).click();
  await newSection.getByText("Тестовый урок").waitFor();
  await newSection.getByRole("link", { name: "Задания" }).click();
  await ap.getByRole("button", { name: "Добавить задание" }).click();
  await ap.locator("textarea").nth(2).fill("Тестовое объяснение");
  await ap.getByRole("button", { name: "Сохранить" }).click();
  await ap.getByText("Тестовое объяснение").waitFor({ state: "detached" }).catch(() => {});
  await ap.getByRole("cell", { name: "Вопрос?" }).waitFor();
  check(true, "задание создано через форму");

  // некорректный JSON показывает ошибку, а не падает
  await ap.getByRole("button", { name: "Изменить" }).click();
  await ap.locator("textarea").nth(1).fill("{broken");
  await ap.getByRole("button", { name: "Сохранить" }).click();
  check(await ap.getByRole("alert").getByText(/JSON/).isVisible(), "некорректный JSON отклоняется с понятной ошибкой");
  await ap.screenshot({ path: join(SHOTS, "11-admin-editor.png"), fullPage: true });
  await admin.context.close();
} finally {
  await browser.close();
}

log(failures === 0 ? "\nВсе проверки пройдены ✓" : `\nПровалено проверок: ${failures}`);
process.exit(failures === 0 ? 0 : 1);
