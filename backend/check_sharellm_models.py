r"""Ручная проверка доступных текстовых моделей; ключи в отчёт не записываются.

Запуск из корня: .\.venv\Scripts\python.exe backend/check_sharellm_models.py
Проверка расходует квоту выбранного аккаунта. Настройки приложения не изменяются.
"""
import json
import re
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
from pathlib import Path

import httpx
from dotenv import dotenv_values


def main() -> None:
    root = Path(__file__).resolve().parent.parent
    config = dotenv_values(root / ".env")
    key = config.get("SHARELLM_API_KEY")
    if not key:
        raise SystemExit("В корневом .env не задан SHARELLM_API_KEY")
    base = (config.get("SHARELLM_BASE_URL") or "https://sharellm.net/v1").rstrip("/")
    headers = {"Authorization": f"Bearer {key}"}
    results = []
    skipped = []
    with httpx.Client(timeout=httpx.Timeout(45, connect=10), headers=headers) as client:
        catalog = client.get(f"{base}/models")
        if not catalog.is_success:
            raise SystemExit(f"Каталог недоступен: HTTP {catalog.status_code}")
        models = []
        for entry in catalog.json()["data"]:
            model = entry["id"]
            if any(part in model.casefold() for part in ("image", "-asr", "-tts", "embedding", "rerank", "video")):
                skipped.append(model)
            else:
                models.append(model)

        def check(model: str) -> dict:
            start = time.monotonic()
            result = {"model": model}
            try:
                response = client.post(f"{base}/chat/completions", json={
                    "model": model,
                    "messages": [{"role": "user", "content": "Сколько будет 2 + 2? Ответь только числом."}],
                    "max_tokens": 128, "stream": False,
                })
                result["http_status"] = response.status_code
                try:
                    payload = response.json()
                except ValueError:
                    payload = {}
                if response.is_success:
                    choices = payload.get("choices") or []
                    choice = choices[0] if choices else {}
                    message = choice.get("message") or {}
                    content = message.get("content")
                    if isinstance(content, list):
                        content = "\n".join(part.get("text", "") for part in content if isinstance(part, dict))
                    result["status"] = "answered" if isinstance(content, str) and content.strip() else "empty_response"
                    answer = content.strip().replace(key, "[REDACTED]") if isinstance(content, str) else ""
                    result["answer"] = re.sub(r"\b(?:\d{1,3}\.){3}\d{1,3}\b", "[IP REDACTED]", answer)[:160]
                    result["finish_reason"] = choice.get("finish_reason")
                    result["matches_expected"] = answer == "4"
                    result["complete"] = choice.get("finish_reason") == "stop"
                    result["reasoning_present"] = bool(message.get("reasoning_content") or message.get("reasoning"))
                else:
                    result["status"] = "http_error"
                    error = payload.get("error") or {}
                    if isinstance(error, dict):
                        result["error_type"] = str(error.get("type") or "")[:100]
                        error_message = str(error.get("message") or "").replace(key, "[REDACTED]")
                        result["error_message"] = re.sub(r"\b(?:\d{1,3}\.){3}\d{1,3}\b", "[IP REDACTED]", error_message)[:350]
            except httpx.TimeoutException:
                result["status"] = "timeout"
            except httpx.HTTPError as exc:
                result["status"] = "network_error"
                result["error_type"] = type(exc).__name__
            except (ValueError, TypeError, KeyError, AttributeError) as exc:
                result["status"] = "invalid_response"
                result["error_type"] = type(exc).__name__
            result["seconds"] = round(time.monotonic() - start, 2)
            return result

        report_path = root / "output" / "sharellm-model-check.json"
        report_path.parent.mkdir(parents=True, exist_ok=True)
        started = datetime.now(timezone.utc).isoformat()
        print(f"Checking {len(models)} text models; skipping {len(skipped)} non-text models", flush=True)
        with ThreadPoolExecutor(max_workers=3) as executor:
            futures = [executor.submit(check, model) for model in models]
            for future in as_completed(futures):
                result = future.result()
                results.append(result)
                print(json.dumps(result, ensure_ascii=False), flush=True)
                report_path.write_text(json.dumps({
                    "started_at": started, "endpoint": f"{base}/chat/completions",
                    "request": {"max_tokens": 128, "stream": False, "timeout_seconds": 45, "concurrency": 3},
                    "configured_model": config.get("SHARELLM_MODEL"),
                    "total_models": len(models), "tested_models": len(results), "skipped": skipped,
                    "results": sorted(results, key=lambda item: item["model"]),
                }, ensure_ascii=False, indent=2), encoding="utf-8")
        passed = sum(bool(r.get("matches_expected") and r.get("complete")) for r in results)
        print(f"Finished: {len(results)} checked, {passed} returned the expected complete answer", flush=True)
        print(f"Report: {report_path}", flush=True)


if __name__ == "__main__":
    main()
