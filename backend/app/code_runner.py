"""Запуск кода: через сервис runner (RUNNER_URL) или, если он не задан, локально — только для разработки и тестов."""
import json
import threading
import urllib.error
import urllib.request

from . import sandbox
from .config import settings


class RunnerUnavailable(RuntimeError):
    """Сервис запуска недоступен или перегружен."""


_local_slots = threading.BoundedSemaphore(2)


def execute(files: dict[str, str], stdin: str = "", entry: str = "main.py") -> dict:
    """Выполняет entry из files и возвращает {stdout, stderr, exit_code, timed_out, truncated, duration_ms}."""
    if not settings.runner_url:
        with _local_slots:
            return sandbox.run(files, stdin, entry).to_dict()

    body = json.dumps({"files": files, "entry": entry, "stdin": stdin}).encode()
    request = urllib.request.Request(
        settings.runner_url.rstrip("/") + "/run", data=body, headers={"Content-Type": "application/json"}, method="POST"
    )
    try:
        with urllib.request.urlopen(request, timeout=sandbox.WALL_TIMEOUT + 15) as response:
            return json.loads(response.read())
    except urllib.error.HTTPError as exc:
        detail = json.loads(exc.read() or b"{}").get("detail", "")
        if exc.code == 422:
            raise ValueError(detail) from exc
        raise RunnerUnavailable(detail or "Сервер запуска кода недоступен") from exc
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        raise RunnerUnavailable("Сервер запуска кода недоступен") from exc


def run_program(code: str, stdin: str = "") -> dict:
    """Свободный запуск программы ученика (песочница, кнопка «Запустить»)."""
    return execute({"main.py": code}, stdin)


def live_request(path: str, data: dict) -> dict:
    """Same protocol locally and in Docker; workers always live in runner."""
    if not settings.runner_url:
        from .plc_sessions import sessions
        if path == "/sessions":
            return sessions.create(data["files"], data["cycle_ms"])
        return sessions.request(data["session_id"], data["command"], data.get("writes"))
    request = urllib.request.Request(settings.runner_url.rstrip("/") + path,
                                     data=json.dumps(data).encode(),
                                     headers={"Content-Type": "application/json"}, method="POST")
    try:
        with urllib.request.urlopen(request, timeout=sandbox.WALL_TIMEOUT + 10) as response:
            return json.loads(response.read())
    except urllib.error.HTTPError as exc:
        detail = json.loads(exc.read() or b"{}").get("detail", "Сервис ПЛК недоступен")
        if exc.code == 422:
            raise ValueError(detail) from exc
        raise RunnerUnavailable(detail) from exc
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        raise RunnerUnavailable("Сервис ПЛК недоступен") from exc
