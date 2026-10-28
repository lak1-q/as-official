"""Выполнение пользовательского Python-кода в отдельном процессе с ограничениями.

Это второй рубеж защиты. Первый — контейнер runner (docker-compose.yml): отдельный пользователь
без прав, корень только для чтения, нет сети наружу и доступа к базе, лимиты памяти и числа процессов.
Внутри контейнера каждый запуск — новый процесс `python -I` во временной папке:
  • лимиты CPU, памяти, размера файлов и числа процессов (на Linux — через setrlimit);
  • общий таймаут по часам: процесс убивается вместе со всей группой;
  • вывод пишется в файлы (их размер ограничен) и обрезается до OUTPUT_LIMIT;
  • окружение пустое: секреты сервера процессу не видны.
Без контейнера (локальная разработка, тесты) работает только второй рубеж — для чужого кода этого мало.
"""
import os
import shutil
import signal
import subprocess
import sys
import tempfile
import time
from dataclasses import asdict, dataclass

CODE_LIMIT = 20_000  # символов кода
STDIN_LIMIT = 10_000
OUTPUT_LIMIT = 20_000  # символов в stdout/stderr, остальное обрезается
WALL_TIMEOUT = 5.0  # секунд по часам
CPU_SECONDS = 3
MEMORY_BYTES = 256 * 1024 * 1024
FILE_BYTES = 1024 * 1024
MAX_PROCESSES = 64


@dataclass
class RunResult:
    stdout: str
    stderr: str
    exit_code: int | None
    timed_out: bool
    truncated: bool
    duration_ms: int

    def to_dict(self) -> dict:
        return asdict(self)


def _limit_resources() -> None:  # pragma: no cover — выполняется в дочернем процессе на Linux
    import resource

    os.setsid()  # своя группа процессов: по таймауту убиваем всех потомков разом
    resource.setrlimit(resource.RLIMIT_CPU, (CPU_SECONDS, CPU_SECONDS))
    resource.setrlimit(resource.RLIMIT_AS, (MEMORY_BYTES, MEMORY_BYTES))
    resource.setrlimit(resource.RLIMIT_FSIZE, (FILE_BYTES, FILE_BYTES))
    resource.setrlimit(resource.RLIMIT_NPROC, (MAX_PROCESSES, MAX_PROCESSES))
    resource.setrlimit(resource.RLIMIT_NOFILE, (64, 64))
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))


def _read(path: str, workdir: str) -> tuple[str, bool]:
    with open(path, encoding="utf-8", errors="replace") as f:
        text = f.read(OUTPUT_LIMIT + 1)
    truncated = len(text) > OUTPUT_LIMIT or os.path.getsize(path) > OUTPUT_LIMIT * 4
    # Пути временной папки ученику не нужны: «File "/tmp/xyz/main.py"» → «File "main.py"».
    return text[:OUTPUT_LIMIT].replace(workdir + os.sep, ""), truncated


def _kill(proc: subprocess.Popen) -> None:
    try:
        if os.name == "posix":
            os.killpg(proc.pid, signal.SIGKILL)
        else:
            proc.kill()
    except (ProcessLookupError, PermissionError, OSError):
        pass


def run(files: dict[str, str], stdin: str = "", entry: str = "main.py") -> RunResult:
    """Запускает entry из набора файлов {имя: текст} и возвращает вывод."""
    workdir = tempfile.mkdtemp(prefix="run-")
    try:
        for name, text in files.items():
            with open(os.path.join(workdir, name), "w", encoding="utf-8") as f:
                f.write(text)
        out_path, err_path = os.path.join(workdir, ".stdout"), os.path.join(workdir, ".stderr")
        # -I игнорирует переменные PYTHON*, поэтому кодировку задаёт флаг -X utf8.
        env = {"PATH": "/usr/local/bin:/usr/bin:/bin", "LANG": "C.UTF-8"}
        if os.name != "posix":  # на Windows без SYSTEMROOT Python не стартует
            env["SYSTEMROOT"] = os.environ.get("SYSTEMROOT", "")
        started = time.monotonic()
        with open(out_path, "wb") as out, open(err_path, "wb") as err:
            proc = subprocess.Popen(
                [sys.executable, "-I", "-B", "-X", "utf8", entry],
                cwd=workdir,
                env=env,
                stdin=subprocess.PIPE,
                stdout=out,
                stderr=err,
                preexec_fn=_limit_resources if os.name == "posix" else None,
            )
            timed_out = False
            try:
                proc.communicate(stdin.encode("utf-8"), timeout=WALL_TIMEOUT)
            except subprocess.TimeoutExpired:
                timed_out = True
                _kill(proc)
                proc.wait()
            # Потомки могли пережить основной процесс — гасим всю группу.
            _kill(proc)
        duration = int((time.monotonic() - started) * 1000)
        stdout, cut_out = _read(out_path, workdir)
        stderr, cut_err = _read(err_path, workdir)
        exit_code = proc.returncode
        # Превышение лимита CPU приходит сигналом SIGXCPU/SIGKILL — для ученика это тоже «слишком долго».
        if exit_code is not None and exit_code < 0 and -exit_code in (getattr(signal, "SIGXCPU", 24), signal.SIGKILL):
            timed_out = True
        return RunResult(stdout, stderr, None if timed_out else exit_code, timed_out, cut_out or cut_err, duration)
    finally:
        shutil.rmtree(workdir, ignore_errors=True)
