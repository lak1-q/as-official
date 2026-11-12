r"""Прямой запрос без передачи исходного кода через PowerShell pipe.

Запуск: .\.venv\Scripts\python.exe -X utf8 output/sharellm_request.py
"""
import argparse
import json
from pathlib import Path

import httpx
from dotenv import dotenv_values


def main() -> None:
    parser = argparse.ArgumentParser(description="Прямой запрос к модели")
    parser.add_argument("--question", help="Текст вопроса; если не задан, запрашивается в консоли")
    parser.add_argument("--question-file", type=Path, help="Файл с вопросом в UTF-8")
    parser.add_argument("--model", help="Другая модель для разовой проверки")
    args = parser.parse_args()
    root = Path(__file__).resolve().parent.parent
    config = dotenv_values(root / ".env", encoding="utf-8")
    key = config.get("SHARELLM_API_KEY")
    model = args.model or config.get("SHARELLM_MODEL")
    if not key or not model or not model.strip():
        raise SystemExit("Укажите SHARELLM_API_KEY и SHARELLM_MODEL в корневом .env")
    if args.question_file:
        question = args.question_file.read_text(encoding="utf-8-sig").strip()
    else:
        question = (args.question if args.question is not None else input("Ваш вопрос: ")).strip()
    if not question:
        raise SystemExit("Введите непустой вопрос")
    if "?" in question and not any(c.isalpha() for c in question):
        raise SystemExit("Вопрос содержит только знаки вопроса. Проверьте кодировку или используйте --question-file.")
    body = {
        "model": model,
        "messages": [
            {"role": "system", "content": "Ответь на вопрос пользователя по-русски."},
            {"role": "user", "content": question},
        ],
        "max_tokens": 2000,
        "stream": False,
    }
    base = (config.get("SHARELLM_BASE_URL") or "https://sharellm.net/v1").rstrip("/")
    print("Модель:", model, flush=True)
    print("Отправленный вопрос:", question, flush=True)
    try:
        response = httpx.post(
            f"{base}/chat/completions",
            headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json; charset=utf-8"},
            content=json.dumps(body, ensure_ascii=True).encode("utf-8"),
            timeout=float(config.get("SHARELLM_TIMEOUT_SECONDS") or 90),
        )
        print("HTTP:", response.status_code)
        print(response.text.replace(key, "[КЛЮЧ СКРЫТ]"))
    except httpx.TimeoutException:
        print("Истекло время ожидания ответа.")
    except httpx.HTTPError as exc:
        print("Ошибка соединения:", type(exc).__name__)


if __name__ == "__main__":
    main()
