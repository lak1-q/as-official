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

// Контент курса, который проходит сценарий: backend/content/asutp/ (course.json — описание курса, остальное — разделы).
const contentDir = join(here, "..", "..", "backend", "content", "asutp");
const sections = readdirSync(contentDir)
  .filter((f) => f.endsWith(".json") && f !== "course.json")
  .sort()
  .map((f) => JSON.parse(readFileSync(join(contentDir, f), "utf8")));
const lessons = sections.flatMap((s) => s.lessons.map((l) => ({ ...l, section: s })));
const totalExercises = lessons.reduce((n, l) => n + l.exercises.length, 0);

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

/** Селектор по data-testid. */
const T = (id) => `[data-testid="${id}"]`;
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// У вариантов с номером текст кнопки = «номер + текст» («1» + «0 бар» = «10 бар»), поэтому ищем по span с текстом.
const keyed = (page, container, text) =>
  page
    .locator(`${container} button`)
    .filter({ has: page.locator("[data-option-text]", { hasText: new RegExp(`^${esc(text)}$`) }) })
    .first();
const plain = (page, container, text) => page.locator(container).getByText(text, { exact: true }).first();

async function answer(page, ex, wrong = false) {
  switch (ex.type) {
    case "choice": {
      const options = ex.options;
      const pick = wrong ? options.find((_, i) => i !== ex.correct) : options[ex.correct];
      await keyed(page, T("options"), pick).click();
      break;
    }
    case "matching": {
      const pairs = ex.pairs;
      for (let i = 0; i < pairs.length; i++) {
        const right = wrong ? pairs[(i + 1) % pairs.length][1] : pairs[i][1];
        await page.locator(T("matching-left")).getByText(pairs[i][0], { exact: true }).click();
        await page.locator(T("matching-right")).getByText(right, { exact: true }).click();
      }
      break;
    }
    case "ordering": {
      const items = wrong ? [...ex.items].reverse() : ex.items;
      for (const item of items) await plain(page, T("ordering-pool"), item).click();
      break;
    }
    case "build_scheme": {
      const elementIds = ex.elements.map((e) => e.id);
      for (const [slot, element] of Object.entries(ex.answer)) {
        const chosen = wrong ? elementIds.find((id) => id !== element) : element;
        await page.locator(`button[data-element="${chosen}"]`).click();
        await page.locator(`g[data-scheme-slot="${slot}"]`).click();
      }
      break;
    }
    case "find_error": {
      if (ex.items) {
        const index = wrong ? (ex.error + 1) % ex.items.length : ex.error;
        await keyed(page, T("options"), ex.items[index]).click();
      } else {
        const slots = Object.keys(ex.filled);
        const target = wrong ? slots.find((s) => s !== ex.error) : ex.error;
        await page.locator(`g[data-scheme-slot="${target}"]`).click();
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
    page.waitForSelector(T("home")).then(() => "ok"),
    page.getByRole("alert").waitFor().then(() => "exists"),
  ]);
  if (outcome === "exists") {
    await page.getByRole("tab", { name: "Вход" }).click();
    await page.getByRole("button", { name: "Войти" }).click();
    await page.waitForSelector(T("home"));
  }
  // После входа — главная; курс выбираем через меню «Курсы».
  await page.getByRole("link", { name: /Курсы/ }).click();
  await chooseCourse(page, COURSE);
  return { context, page };
}

async function chooseCourse(page, slug) {
  await page.locator(`${T("course-card")}[data-course="${slug}"]`).getByRole("button").click();
  await page.waitForSelector(T("path"));
}

async function openNextLesson(page) {
  await page.locator(`${T("lesson-node")}[data-state="available"]`).first().click();
  await page.getByRole("link", { name: /^(Начать|Повторить)$/ }).click();
  await page.waitForSelector(T("exercise"));
}

// ---------------------------------------------------------------- сценарии

const browser = await chromium.launch({ executablePath: EDGE, headless: true });
const stamp = Date.now();
const SECTION_NO = 100 + (stamp % 800); // уникальный номер раздела для повторных запусков
const COURSE = "asutp";

try {
  // ===== 1. Полное прохождение курса
  log("\n[1] Регистрация и прохождение всех уроков");
  const { context, page } = await register(browser, `student${stamp}@example.com`);
  check((await page.getByTestId("course-title").innerText()).includes("АСУТП"), "после входа выбран курс АСУТП");
  check(/\/courses\/\d+$/.test(new URL(page.url()).pathname), "путь курса открыт по адресу /courses/<id>");
  const mainNav = page.getByRole("navigation", { name: "Основная навигация" });
  check(
    (await mainNav.getByRole("link", { name: /Путь|Прогресс/ }).count()) === 0,
    "«Путь» и «Прогресс» не в главном меню, а внутри курса",
  );
  check(await page.locator(T("path-section")).count() === 6, "на пути 6 разделов");
  check(await page.locator(T("lesson-node")).count() === 18, "на пути 18 уроков");
  check((await page.locator(`${T("lesson-node")}[data-state="available"]`).count()) === 1, "доступен только первый урок");
  await page.screenshot({ path: join(SHOTS, "01-path.png") });

  let answered = 0;
  let shotTypes = new Set();
  for (const [lessonIndex, lesson] of lessons.entries()) {
    await openNextLesson(page);
    const total = lesson.exercises.length;
    for (let i = 0; i < total; i++) {
      const prompt = (await page.getByTestId("exercise-prompt").innerText()).trim();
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
        const feedback = await page.getByTestId("lesson-foot").innerText().catch(() => "");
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
    await page.waitForSelector(T("path"));
    process.stdout.write(`  урок ${lessonIndex + 1}/${lessons.length} «${lesson.title}» ✓\r`);
  }
  log("");
  check(answered === lessons.reduce((n, l) => n + l.exercises.length, 0), `решено заданий: ${answered}`);
  check((await page.locator(`${T("lesson-node")}[data-state="completed"]`).count()) === 18, "все 18 уроков отмечены пройденными");
  check((await page.getByTestId("streak").innerText()).includes("1"), "серия дней = 1");
  await page.screenshot({ path: join(SHOTS, "04-path-done.png"), fullPage: true });

  // Главная: открывается по надписи «Приложение», в меню её нет.
  check((await mainNav.getByRole("link", { name: /Главная/ }).count()) === 0, "«Главной» нет в меню");
  await page.getByTestId("brand").filter({ visible: true }).click();
  await page.waitForSelector(T("home"));
  check((await page.getByTestId("home-streak").innerText()) === "1", "на главной видна серия дней");
  check((await page.getByTestId("home-continue").innerText()).includes("18/18"), "на главной — последний курс и прогресс");
  const myRow = await page.getByTestId("leaderboard-me").innerText();
  check(myRow.includes("Вы") && myRow.includes("270 XP"), `в таблице лидеров видно моё место и очки (${myRow.replace(/\s+/g, " ")})`);
  await page.screenshot({ path: join(SHOTS, "04-home.png"), fullPage: true });
  await page.getByTestId("home-continue").getByRole("link", { name: /Продолжить/ }).click();
  await page.waitForSelector(T("path"));

  await page.getByRole("link", { name: /Прогресс/ }).click();
  await page.waitForSelector(T("stat-card"));
  check(/\/courses\/\d+\/progress$/.test(new URL(page.url()).pathname), "прогресс — вкладка курса /courses/<id>/progress");
  check((await page.getByTestId("stat-card").first().innerText()).includes("всего XP"), "экран прогресса открывается");
  const accuracyTexts = await page.getByTestId("accuracy-value").allInnerTexts();
  check(accuracyTexts.length === 6 && accuracyTexts.every((t) => t === "100%"), `точность по разделам: ${accuracyTexts.join(", ")}`);
  await page.screenshot({ path: join(SHOTS, "05-progress.png"), fullPage: true });

  await page.getByRole("link", { name: /Курсы/ }).click();
  const card = page.locator(`${T("course-card")}[data-course="${COURSE}"]`);
  await card.waitFor();
  check((await card.innerText()).includes("18/18"), "в карточке курса виден прогресс 18/18");
  check((await card.innerText()).includes("Текущий"), "курс отмечен текущим");
  await page.screenshot({ path: join(SHOTS, "05-courses.png"), fullPage: true });
  await chooseCourse(page, COURSE);

  await page.getByRole("link", { name: /Настройки/ }).click();
  await page.getByRole("radio", { name: "15 мин" }).click();
  await page.getByText("Сохранено").waitFor();
  check(true, "настройки сохраняются");

  // Смена пароля: текущая вкладка остаётся в аккаунте (получает новый токен).
  const pwForm = page.getByTestId("change-password");
  await pwForm.getByLabel("Текущий пароль").fill("password123");
  await pwForm.getByLabel("Новый пароль", { exact: true }).fill("password456");
  await pwForm.getByLabel("Повторите новый пароль").fill("password456");
  await pwForm.getByRole("button", { name: "Сменить пароль" }).click();
  check(await pwForm.getByText("Пароль изменён").waitFor({ timeout: 5000 }).then(() => true, () => false), "пароль меняется в настройках");
  await page.screenshot({ path: join(SHOTS, "06-settings.png") });

  // сессия сохраняется при перезагрузке
  await page.reload();
  await page.waitForSelector(T("content"));
  check(!page.url().includes("/login"), "после перезагрузки пользователь остаётся в аккаунте");
  await context.close();

  // ===== 2. Сердца
  log("\n[2] Три ошибки подряд — урок проваливается");
  const second = await register(browser, `loser${stamp}@example.com`);
  const sp = second.page;
  await openNextLesson(sp);
  const first = lessons[0];
  const heartsText = async () => (await sp.getByTestId("hearts").getAttribute("data-hearts"));
  check((await heartsText()) === "3", "в начале урока 3 сердца");
  for (let attempt = 1; attempt <= 3; attempt++) {
    const prompt = (await sp.getByTestId("exercise-prompt").innerText()).trim();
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
  await sp.waitForSelector(T("exercise"));
  check((await heartsText()) === "3", "после повторного старта снова 3 сердца");
  await second.context.close();

  // ===== 3. Админка
  log("\n[3] Админка");
  const regular = await register(browser, `plain${stamp}@example.com`);
  check((await regular.page.getByRole("link", { name: /Админка/ }).count()) === 0, "обычному пользователю админка не показывается");
  await regular.page.goto(`${BASE}/admin`);
  await regular.page.waitForSelector(T("home"));
  check(!regular.page.url().includes("/admin"), "переход на /admin перенаправляет обычного пользователя");
  await regular.context.close();

  const admin = await register(browser, "admin@example.com", { width: 1200, height: 900 });
  const ap = admin.page;
  await ap.getByRole("link", { name: /Админка/ }).click();
  await ap.waitForSelector(T("admin-section"));
  check((await ap.locator(T("admin-section"), { hasNotText: "Раздел для проверки" }).count()) === 6, "в админке 6 разделов курса");
  await ap.screenshot({ path: join(SHOTS, "09-admin.png"), fullPage: true });

  await ap.getByRole("tab", { name: "Метрики" }).click();
  await ap.getByText("Первый урок").first().waitFor();
  check(true, "вкладка метрик открывается");
  await ap.screenshot({ path: join(SHOTS, "10-metrics.png"), fullPage: true });
  // Вкладка «Вопросы»: любой вопрос курса находится поиском и открывается в просмотре.
  await ap.getByRole("tab", { name: "Вопросы" }).click();
  const questions = ap.getByTestId("admin-questions");
  await questions.getByTestId("questions-count").waitFor();
  const firstQuestion = lessons[0].exercises.find((e) => e.type === "choice");
  check((await questions.getByTestId("questions-count").innerText()).includes(`из ${totalExercises}`), `во вкладке «Вопросы» все ${totalExercises} вопросов курса`);
  await questions.getByLabel("Поиск").fill(firstQuestion.prompt);
  check((await questions.getByTestId("questions-count").innerText()).startsWith("Найдено: 1 "), "поиск находит вопрос по тексту");
  await questions.getByRole("button", { name: "Просмотр" }).click();
  const coursePreview = ap.getByTestId("exercise-preview");
  check((await coursePreview.getByTestId("preview-caption").innerText()).includes("Раздел 1"), "в просмотре видно, где вопрос в курсе");
  await keyed(ap, `${T("exercise-preview")} ${T("options")}`, firstQuestion.options[firstQuestion.correct]).click();
  await coursePreview.getByRole("button", { name: "Проверить", exact: true }).click();
  check(await coursePreview.getByText("Верно!").waitFor({ timeout: 5000 }).then(() => true, () => false), "вопрос курса решается в просмотре");
  await ap.screenshot({ path: join(SHOTS, "10-admin-questions-preview.png") });
  await ap.keyboard.press("Escape");
  await coursePreview.waitFor({ state: "detached" });
  await questions.getByLabel("Поиск").fill("");
  await ap.screenshot({ path: join(SHOTS, "10-admin-questions.png") });

  await ap.getByRole("tab", { name: "Контент" }).click();

  // Новый курс-черновик: создаётся через форму и становится выбранным; дальше работаем в нём.
  await ap.getByRole("button", { name: "Новый курс" }).click();
  await ap.getByLabel("Название курса").fill(`Курс для проверки ${stamp}`);
  await ap.getByLabel("Код").fill(`e2e-${stamp}`);
  await ap.getByRole("button", { name: "Создать курс" }).click();
  await ap.getByRole("button", { name: "Сохранить курс" }).waitFor();
  check((await ap.getByLabel("Курс", { exact: true }).innerText()).includes(`Курс для проверки ${stamp}`), "курс создан и выбран в админке");
  check((await ap.locator(T("admin-section")).count()) === 0, "в новом курсе пока нет разделов");

  await ap.getByLabel("Название раздела").fill("Раздел для проверки");
  await ap.getByLabel("Номер раздела").fill(String(SECTION_NO));
  await ap.getByRole("button", { name: "Добавить раздел" }).click();
  await ap.getByText(`${SECTION_NO}. Раздел для проверки`).waitFor();
  const newSection = ap.locator(T("admin-section"), { hasText: `${SECTION_NO}. Раздел для проверки` });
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

  // Просмотр задания глазами ученика: решить и проверить прямо в админке.
  await ap.getByRole("button", { name: "Просмотр" }).first().click();
  const preview = ap.getByTestId("exercise-preview");
  await preview.getByTestId("exercise-prompt").waitFor();
  await preview.getByRole("button", { name: "Показать ответ" }).click();
  check((await preview.getByTestId("preview-answer").innerText()).includes("Вариант 1"), "в просмотре виден правильный ответ");
  await keyed(ap, `${T("exercise-preview")} ${T("options")}`, "Вариант 1").click();
  await preview.getByRole("button", { name: "Проверить", exact: true }).click();
  check(await preview.getByText("Верно!").waitFor({ timeout: 5000 }).then(() => true, () => false), "задание решается и проверяется в просмотре");
  await ap.screenshot({ path: join(SHOTS, "12-admin-preview.png") });
  await ap.keyboard.press("Escape");
  await preview.waitFor({ state: "detached" });

  // некорректный JSON показывает ошибку, а не падает
  await ap.getByRole("button", { name: "Изменить" }).click();
  await ap.locator("textarea").nth(1).fill("{broken");
  await ap.getByRole("button", { name: "Сохранить" }).click();
  const jsonError = await ap.getByRole("alert").getByText(/JSON/).waitFor({ timeout: 5000 }).then(() => true, () => false);
  check(jsonError, "некорректный JSON отклоняется с понятной ошибкой");
  await ap.screenshot({ path: join(SHOTS, "11-admin-editor.png"), fullPage: true });
  await admin.context.close();

  // ===== 4. Python: код выполняется на сервере
  log("\n[4] Python: песочница и задачи на код");
  const py = await register(browser, `coder${stamp}@example.com`);
  const pp = py.page;
  const typeCode = async (scope, code) => {
    await scope.locator(".cm-content").click();
    await pp.keyboard.press("Control+A");
    await pp.keyboard.insertText(code);
  };

  await pp.getByRole("link", { name: /Песочница/ }).click();
  const playground = pp.getByTestId("playground");
  await typeCode(playground, "n = int(input())\nprint(sum(range(n + 1)))");
  await playground.getByLabel(/Ввод/).fill("100");
  await playground.getByRole("button", { name: "Запустить" }).click();
  const runOutput = playground.getByTestId("run-output");
  await runOutput.waitFor({ timeout: 15000 });
  check((await runOutput.innerText()).includes("5050"), "песочница выполняет код на сервере");
  await pp.screenshot({ path: join(SHOTS, "13-playground.png"), fullPage: true });

  // ПЛК: примеры ST (текст) и LD (схема) компилируются и симулируются на сервере.
  await playground.getByRole("tab", { name: /ПЛК/ }).click();
  const plc = pp.getByTestId("plc-workbench");
  const plcColumn = async (name) => {
    const table = plc.getByTestId("trace-table");
    await table.waitFor({ timeout: 20000 });
    const index = (await table.locator("th").allInnerTexts()).indexOf(name);
    return table.locator(`tbody tr td:nth-child(${index + 1})`).allInnerTexts();
  };
  await plc.getByRole("tab", { name: "ST", exact: true }).click();
  await plc.getByRole("button", { name: "Запустить симуляцию" }).click();
  check((await plcColumn("Parts")).at(-1) === "2", "ST: конвейер насчитал 2 детали за 12 циклов");
  await plc.getByRole("tab", { name: "LD", exact: true }).click();
  await plc.getByRole("button", { name: "Запустить симуляцию" }).click();
  check((await plcColumn("Lamp")).join(" ").startsWith("FALSE FALSE FALSE TRUE"), "LD: лампа загорается через 200 мс после пуска");
  await pp.screenshot({ path: join(SHOTS, "13-plc-ld.png"), fullPage: true });

  // Первый урок курса Python целиком через интерфейс.
  await pp.getByRole("link", { name: /Курсы/ }).click();
  await chooseCourse(pp, "python");
  const pyDir = join(here, "..", "..", "backend", "content", "python");
  const pyLesson = JSON.parse(readFileSync(join(pyDir, "01.json"), "utf8")).lessons[0];
  await openNextLesson(pp);
  for (let i = 0; i < pyLesson.exercises.length; i++) {
    const prompt = (await pp.getByTestId("exercise-prompt").innerText()).trim();
    const ex = pyLesson.exercises.find((e) => e.prompt === prompt);
    if (!ex) throw new Error(`Python: задание «${prompt}» не найдено`);
    if (ex.type === "choice") await keyed(pp, T("options"), ex.options[ex.correct]).click();
    else if (ex.type === "predict") await pp.getByLabel("Что появится на экране").fill(ex.output);
    else if (ex.type === "fill") for (const [j, variants] of ex.blanks.entries()) await pp.getByLabel(`Пропуск ${j + 1}`).fill(variants[0]);
    else if (ex.type === "code") {
      const task = pp.getByTestId("code-task");
      // Сначала неверное решение: видны результаты тестов, сердце не тратится.
      await typeCode(task, 'print("не то")');
      await pp.getByRole("button", { name: "Проверить", exact: true }).click();
      await pp.getByTestId("test-results").waitFor({ timeout: 15000 });
      check((await pp.getByTestId("test-results").innerText()).includes("пройдено 0"), "неверный код: видны непройденные тесты");
      check((await pp.getByTestId("hearts").getAttribute("data-hearts")) === "3", "неудачная проверка кода не тратит сердце");
      await pp.screenshot({ path: join(SHOTS, "14-code-wrong.png"), fullPage: true });
      await typeCode(task, ex.solution);
    }
    await pp.getByRole("button", { name: "Проверить", exact: true }).click();
    try {
      await pp.getByText("Верно!").waitFor({ timeout: 15000 });
    } catch (error) {
      await pp.screenshot({ path: join(SHOTS, "fail-python.png"), fullPage: true });
      throw new Error(`Python: не засчитано «${prompt}» (${ex.type})\n${error.message}`);
    }
    if (ex.type === "code") await pp.screenshot({ path: join(SHOTS, "15-code-ok.png"), fullPage: true });
    await pp.getByRole("button", { name: "Продолжить", exact: true }).click();
  }
  await pp.getByTestId("lesson-done").waitFor({ timeout: 10000 });
  check(true, `первый урок Python пройден через интерфейс (${pyLesson.exercises.length} заданий)`);
  await py.context.close();
} finally {
  await browser.close();
}

log(failures === 0 ? "\nВсе проверки пройдены ✓" : `\nПровалено проверок: ${failures}`);
process.exit(failures === 0 ? 0 : 1);
