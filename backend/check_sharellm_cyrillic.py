"""Сравнивает русский и английский вопросы и два варианта JSON-кодирования."""
import json
import time
from pathlib import Path

import httpx
from dotenv import dotenv_values


def main() -> None:
    root = Path(__file__).resolve().parent.parent
    config = dotenv_values(root / ".env", encoding="utf-8")
    key = config.get("SHARELLM_API_KEY")
    if not key:
        raise SystemExit("SHARELLM_API_KEY не задан")
    base = (config.get("SHARELLM_BASE_URL") or "https://sharellm.net/v1").rstrip("/")
    model = config.get("SHARELLM_MODEL")
    results = []
    with httpx.Client(timeout=45) as client:
        for label, question, escaped in [
            ("russian_utf8", "Объясни принцип работы ПИД-регулятора одним предложением.", False),
            ("english_utf8", "Explain how a PID controller works in one sentence.", False),
            ("russian_escaped", "Объясни принцип работы ПИД-регулятора одним предложением.", True),
        ]:
            body = {"model": model, "messages": [{"role": "system", "content": "Ответь кратко по-русски."},
                                                      {"role": "user", "content": question}],
                    "max_tokens": 512, "stream": False}
            start = time.monotonic()
            result = {"case": label, "question": question}
            try:
                response = client.post(f"{base}/chat/completions",
                                       headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json; charset=utf-8"},
                                       content=json.dumps(body, ensure_ascii=escaped).encode("utf-8"))
                result["http_status"] = response.status_code
                if response.is_success:
                    choice = response.json()["choices"][0]
                    result["answer"] = str(choice["message"].get("content") or "").replace(key, "[REDACTED]")[:600]
                    result["finish_reason"] = choice.get("finish_reason")
                else:
                    result["error"] = "upstream_http_error"
            except httpx.HTTPError as exc:
                result["error"] = type(exc).__name__
            result["seconds"] = round(time.monotonic() - start, 2)
            results.append(result)
            print(json.dumps(result, ensure_ascii=True), flush=True)
    report = root / "output" / "sharellm-cyrillic-check.json"
    report.write_text(json.dumps({"model": model, "results": results}, ensure_ascii=False, indent=2), encoding="utf-8")


if __name__ == "__main__":
    main()
