"""HTTP-сервис запуска кода (контейнер runner). Только стандартная библиотека, без доступа к базе и секретам.

  POST /run  {"files": {"main.py": "..."}, "entry": "main.py", "stdin": ""}  →  результат sandbox.run
  GET  /health

Запуск: python -m app.sandbox_server  (порт RUNNER_PORT, по умолчанию 8080)
"""
import json
import os
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from . import sandbox
from .plc_sessions import sessions

MAX_PARALLEL = int(os.environ.get("RUNNER_PARALLEL", "4"))
MAX_BODY = 400_000
# Файл может быть скомпилированной программой ПЛК со средой выполнения — он больше кода ученика.
FILE_LIMIT = 120_000
_slots = threading.BoundedSemaphore(MAX_PARALLEL)


def validate(data: object, file_limit: int = FILE_LIMIT) -> tuple[dict[str, str], str, str]:
    """Проверяет запрос; возвращает (files, entry, stdin) или бросает ValueError."""
    if not isinstance(data, dict):
        raise ValueError("Ожидается JSON-объект")
    files, entry, stdin = data.get("files"), data.get("entry", "main.py"), data.get("stdin", "")
    if not isinstance(files, dict) or not files or len(files) > 5:
        raise ValueError("files: от 1 до 5 файлов")
    for name, text in files.items():
        if not (isinstance(name, str) and name.endswith(".py") and name.replace(".py", "").isidentifier()):
            raise ValueError(f"Недопустимое имя файла: {name!r}")
        if not isinstance(text, str) or len(text) > file_limit:
            raise ValueError("Слишком длинный код")
    if entry not in files:
        raise ValueError("entry должен быть одним из files")
    if not isinstance(stdin, str) or len(stdin) > sandbox.STDIN_LIMIT:
        raise ValueError("Слишком длинный ввод")
    return files, entry, stdin


class Handler(BaseHTTPRequestHandler):
    def _reply(self, status: int, payload: dict) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:  # noqa: N802
        if self.path == "/health":
            self._reply(200, {"status": "ok"})
        else:
            self._reply(404, {"detail": "Не найдено"})

    def do_POST(self) -> None:  # noqa: N802
        if self.path not in ("/run", "/sessions", "/sessions/command"):
            return self._reply(404, {"detail": "Не найдено"})
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            return self._reply(422, {"detail": "Неверная длина запроса"})
        if not 0 < length <= (3_000_000 if self.path == "/sessions" else MAX_BODY):
            return self._reply(413, {"detail": "Слишком большой запрос"})
        try:
            data = json.loads(self.rfile.read(length))
            if self.path == "/sessions/command":
                if not isinstance(data, dict):
                    raise ValueError("Ожидается объект")
                return self._reply(200, sessions.request(data.get("session_id"), data.get("command"), data.get("writes")))
            files, entry, stdin = validate(data, 2_000_000 if self.path == "/sessions" else FILE_LIMIT)
            if self.path == "/sessions":
                if entry != "main.py":
                    raise ValueError("Точка входа сессии — main.py")
                return self._reply(200, sessions.create(files, data.get("cycle_ms")))
        except (ValueError, json.JSONDecodeError) as exc:
            return self._reply(422, {"detail": str(exc)})
        except (RuntimeError, OSError) as exc:
            return self._reply(503, {"detail": str(exc)})
        # Ограничиваем одновременные запуски: лишние ждут недолго, потом получают «занято».
        if not _slots.acquire(timeout=10):
            return self._reply(503, {"detail": "Сервер запуска перегружен, попробуйте ещё раз"})
        try:
            result = sandbox.run(files, stdin, entry)
        finally:
            _slots.release()
        self._reply(200, result.to_dict())

    def log_message(self, fmt: str, *args) -> None:
        print(f"runner: {self.address_string()} {fmt % args}", flush=True)


def main() -> None:
    port = int(os.environ.get("RUNNER_PORT", "8080"))
    server = ThreadingHTTPServer(("0.0.0.0", port), Handler)
    print(f"runner: слушаю порт {port}, параллельно до {MAX_PARALLEL} запусков", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
