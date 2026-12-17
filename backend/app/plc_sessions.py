"""Runner-owned, bounded PLC sessions. No application credentials enter workers."""
import collections
import json
import os
import queue
import secrets
import shutil
import subprocess
import sys
import tempfile
import threading
import time

from . import sandbox

TRACE_ROWS = 100
IDLE_SECONDS = 60
MAX_SESSIONS = int(os.environ.get("RUNNER_PARALLEL", "4"))


class Session:
    def __init__(self, files, cycle_ms):
        self.directory = tempfile.mkdtemp(prefix="plc-")
        self.lock = threading.RLock()
        self.closed = False
        self.running = False
        self.error = None
        self.rows = collections.deque(maxlen=TRACE_ROWS)
        self.pending = []
        self.cycle = 0
        self.cycle_ms = cycle_ms
        self.touched = time.monotonic()
        self.replies = queue.Queue(maxsize=2)
        try:
            for name, content in files.items():
                with open(os.path.join(self.directory, name), "w", encoding="utf-8") as stream:
                    stream.write(content)
            env = {"PATH": "/usr/local/bin:/usr/bin:/bin", "LANG": "C.UTF-8"}
            if os.name != "posix":
                env["SYSTEMROOT"] = os.environ.get("SYSTEMROOT", "")
            self.proc = subprocess.Popen(
                [sys.executable, "-I", "-B", "-u", "-X", "utf8", "main.py"],
                cwd=self.directory, env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                stderr=subprocess.DEVNULL, start_new_session=os.name == "posix",
            )
            threading.Thread(target=self._reader, daemon=True).start()
            self.error = self._exchange({"command": "reset"}).get("error")
        except Exception:
            if hasattr(self, "proc"):
                sandbox._kill(self.proc)
                self.proc.wait()
            shutil.rmtree(self.directory, ignore_errors=True)
            raise
        threading.Thread(target=self._loop, daemon=True).start()

    def _reader(self):
        try:
            while True:
                line = self.proc.stdout.readline(131_073)
                if not line or len(line) > 131_072:
                    break
                self.replies.put(json.loads(line))
        except (ValueError, OSError):
            pass
        finally:
            # Only one exchange can be outstanding.
            try:
                self.replies.put_nowait(None)
            except queue.Full:
                pass

    def _exchange(self, message):
        try:
            self.proc.stdin.write((json.dumps(message) + "\n").encode())
            self.proc.stdin.flush()
            reply = self.replies.get(timeout=sandbox.WALL_TIMEOUT)
            if reply is None:
                raise RuntimeError("Процесс ПЛК завершился")
            return reply
        except (queue.Empty, BrokenPipeError, OSError) as exc:
            sandbox._kill(self.proc)
            raise RuntimeError("Превышено время выполнения цикла ПЛК") from exc

    def _scan(self):
        if self.error:
            return
        writes, self.pending = self.pending, []
        try:
            reply = self._exchange({"command": "scan", "writes": writes})
            self.error = reply.get("error")
            if reply.get("row") is not None:
                self.rows.append(reply["row"])
                self.cycle += 1
        except RuntimeError as exc:
            self.error = {"cycle": self.cycle, "line": 0, "message": str(exc)}
        if self.error:
            self.running = False

    def _loop(self):
        deadline = time.monotonic()
        while not self.closed:
            with self.lock:
                if time.monotonic() - self.touched > IDLE_SECONDS:
                    self.close()
                    return
                if self.running and time.monotonic() >= deadline:
                    self._scan()
                    deadline = max(deadline + self.cycle_ms / 1000, time.monotonic())
                elif not self.running:
                    deadline = time.monotonic()
            time.sleep(0.002 if self.running else 0.02)

    def command(self, command, writes=None):
        with self.lock:
            if self.closed:
                raise ValueError("Сессия завершена")
            self.touched = time.monotonic()
            applied_cycle = None
            if command == "start":
                if self.error:
                    raise ValueError("Сбросьте симуляцию после ошибки")
                self.running = True
            elif command == "pause":
                self.running = False
            elif command == "step":
                if self.running:
                    raise ValueError("Сначала остановите симуляцию")
                self._scan()
            elif command == "reset":
                self.running = False
                if self.proc.poll() is not None:
                    raise ValueError("Процесс завершён. Создайте новую сессию")
                reply = self._exchange({"command": "reset"})
                self.error = reply.get("error")
                self.cycle = 0
                self.rows.clear()
                self.pending.clear()
            elif command == "write":
                if self.error:
                    raise ValueError("Сбросьте симуляцию после ошибки")
                if not isinstance(writes, list) or not 1 <= len(writes) <= 100:
                    raise ValueError("Ожидается от 1 до 100 записей")
                if len(self.pending) + len(writes) > 500:
                    raise ValueError("Слишком много ожидающих записей")
                self.pending.extend(writes)
                applied_cycle = self.cycle
            elif command != "snapshot":
                raise ValueError("Неизвестная команда")
            return {"running": self.running, "total_cycles": self.cycle,
                    "rows": list(self.rows), "runtime_error": self.error,
                    "write_cycle": applied_cycle}

    def close(self):
        with self.lock:
            self.closed = True
            self.running = False
            sandbox._kill(self.proc)
            self.proc.wait()
            for stream in (self.proc.stdin, self.proc.stdout):
                stream.close()
            shutil.rmtree(self.directory, ignore_errors=True)


class Sessions:
    def __init__(self):
        self.lock = threading.Lock()
        self.items = {}

    def create(self, files, cycle_ms):
        if not isinstance(cycle_ms, int) or not 1 <= cycle_ms <= 60_000:
            raise ValueError("Интервал цикла — от 1 до 60000 мс")
        with self.lock:
            self.items = {key: value for key, value in self.items.items() if not value.closed}
            if len(self.items) >= MAX_SESSIONS:
                raise ValueError("Все сессии ПЛК заняты. Попробуйте позже")
            key = secrets.token_hex(24)
            self.items[key] = Session(files, cycle_ms)
            return {"session_id": key}

    def request(self, key, command, writes=None):
        with self.lock:
            session = self.items.get(key)
            if session is None:
                raise ValueError("Сессия не найдена")
            if command == "close":
                del self.items[key]
        if command == "close":
            session.close()
            return {"closed": True}
        return session.command(command, writes)


sessions = Sessions()
