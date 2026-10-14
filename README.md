# АСУТП: обучение в стиле Duolingo (MVP)

Веб-приложение (PWA) с короткими интерактивными уроками по основам АСУТП. Реализует MVP из [docs/mvp.md](docs/mvp.md).

- **Клиент:** React + TypeScript + Vite, PWA
- **Сервер:** Python 3.12+ / FastAPI / SQLAlchemy
- **База:** PostgreSQL (для тестов и быстрого запуска подойдёт SQLite)
- **Контент:** 6 разделов, 18 уроков, 149 заданий пяти типов (выбор ответа, сопоставление, порядок, сборка схемы, поиск ошибки) — `backend/content/*.json`

## Быстрый старт (Docker)

```bash
docker compose up -d --build
```

Откройте http://localhost:8080 и зарегистрируйтесь. Курс загружается автоматически при первом старте.

Администратор — пользователь, чей e-mail указан в `ADMIN_EMAIL` при регистрации:

```bash
ADMIN_EMAIL=you@example.com docker compose up -d --build
```

Настройки через переменные окружения: `SECRET_KEY`, `POSTGRES_PASSWORD`, `WEB_PORT`, `SMTP_HOST`/`SMTP_PORT`/`SMTP_USER`/`SMTP_PASSWORD`/`SMTP_FROM` (напоминания по e-mail; без SMTP письма только пишутся в лог).

## Разработка без Docker

```bash
# бэкенд (SQLite по умолчанию)
cd backend
python -m venv .venv && .venv/Scripts/activate        # Linux/macOS: source .venv/bin/activate
pip install -r requirements-dev.txt
python -m app.cli seed                                 # загрузить курс
ADMIN_EMAIL=you@example.com uvicorn app.main:app --reload
python -m app.cli create-admin you@example.com пароль  # либо создать админа командой

# фронтенд (проксирует /api на :8000)
cd frontend
npm install
npm run dev                                            # http://localhost:5173
```

## Проверки

```bash
cd backend && pytest                    # 36 тестов: контент, проверка ответов, API
cd frontend && npm test                 # раскладка схем
cd frontend && node e2e/play-all.mjs    # e2e в реальном браузере (Edge/Chrome через playwright-core)
```

E2E проходит все 18 уроков через интерфейс (все 149 заданий), проверяет сердца и админку.
Нужны запущенные бэкенд и фронтенд; адрес — `E2E_URL`, путь к браузеру — `E2E_BROWSER`.

## Что где

| Модуль MVP | Где |
| --- | --- |
| Аккаунт, цель на день, напоминания | `backend/app/routers/auth.py`, `reminders.py`, `frontend/src/pages/AuthPage.tsx`, `SettingsPage.tsx` |
| Путь курса, плеер урока | `routers/learning.py`, `pages/PathPage.tsx`, `LessonPage.tsx` |
| Пять типов заданий | `backend/app/exercises.py`, `frontend/src/exercises/` |
| Геймификация (XP, серия, сердца, цель) | `routers/learning.py`, `services.py` |
| Прогресс | `routers/progress.py`, `pages/ProgressPage.tsx` |
| Админка контента и метрики | `routers/admin.py`, `pages/AdminPage.tsx`, `AdminLessonPage.tsx` |

## Правила и допущения

- Правильные ответы никогда не уходят на клиент до ответа; варианты перемешиваются на сервере.
- 3 ошибки в уроке — урок нужно пройти заново; неверные задания возвращаются в конец урока.
- XP: 10 за урок, +5 за урок без ошибок. Серия не прерывается, пока не закончился сегодняшний день (в часовом поясе пользователя).
- У урока есть статус (черновик, опубликован, архив) и версия: правка опубликованного урока увеличивает версию, попытки хранят версию, на которой проходились. Удаление задания сохраняет историю ответов.
- Таблицы создаются при старте (`create_all`). Для дальнейших изменений схемы нужны миграции (например, Alembic).

## Важно: контент

Тексты уроков и правильные ответы написаны по общим знаниям об АСУТП и **не проверены экспертом**. Перед пилотом их должен просмотреть преподаватель или практикующий инженер (план MVP, этап 1). Правка — в админке или в JSON с последующей загрузкой.
