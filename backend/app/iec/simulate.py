"""Симуляция программы ПЛК: компиляция и прогон циклов сканирования в песочнице.

В песочницу уходят три файла: iec_runtime.py (среда выполнения), program.py (скомпилированная программа)
и main.py (обвязка). Обвязка перед каждым циклом выставляет время и входы по расписанию, вызывает scan()
и записывает значения переменных. Ошибка выполнения возвращается с номером строки исходной программы.
"""
import json
import secrets
from pathlib import Path

from ..code_runner import execute
from .st_compiler import CompileError, Compiled, compile_st, parse_value

RUNTIME_SOURCE = (Path(__file__).parent / "runtime.py").read_text(encoding="utf-8")
MAX_CYCLES = 500
MAX_COLUMNS = 60

HARNESS = '''import json, os, sys, traceback
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # python -I не добавляет папку скрипта
import iec_runtime as rt
import program

LINE_MAP = {line_map}
SCHEDULE = {schedule}
MARK = {mark!r}
p = program.P_{program}()
rows, error = [], None
for cycle in range({cycles}):
    rt.NOW_MS = cycle * {cycle_ms}
    try:
        for name, value in SCHEDULE.get(str(cycle), []):
            setattr(p, "v_" + name, value)
        p.scan()
    except Exception as exc:
        line = 0
        for frame in traceback.extract_tb(exc.__traceback__):
            if frame.filename.endswith("program.py"):
                line = LINE_MAP.get(frame.lineno, line)
        message = str(exc) if isinstance(exc, rt.IecError) else type(exc).__name__ + ": " + str(exc)
        if isinstance(exc, RecursionError):
            message = "Слишком глубокая рекурсия"
        error = {{"cycle": cycle, "line": line, "message": message}}
        break
    rows.append([cycle, rt.format_time(rt.NOW_MS)] + [rt.format_value(get(), kind) for get, kind in COLUMNS])
sys.stdout.write("\\n" + MARK + json.dumps({{"rows": rows, "error": error}}, ensure_ascii=False) + "\\n")
'''


def _harness(compiled: Compiled, cycles: int, cycle_ms: int, schedule: dict, mark: str) -> str:
    columns = ", ".join(f"(lambda: {c.expr}, {c.type!r})" for c in compiled.columns[:MAX_COLUMNS])
    code = HARNESS.format(
        line_map=repr(compiled.line_map), schedule=repr(schedule), mark=mark,
        program=compiled.program, cycles=cycles, cycle_ms=cycle_ms,
    )
    # COLUMNS ссылается на p, поэтому объявляется после его создания.
    return code.replace("rows, error = [], None", f"COLUMNS = [{columns}]\nrows, error = [], None", 1)


def build_schedule(compiled: Compiled, inputs: list[dict], cycles: int) -> dict[str, list]:
    """Входы симуляции: [{cycle, name, value}] → {номер цикла: [(имя, значение)]}."""
    schedule: dict[str, list] = {}
    for item in inputs:
        name = str(item.get("name", "")).strip().lower()
        if name not in compiled.variables:
            raise CompileError(f"Вход «{item.get('name')}»: такой переменной программы нет (или это не простой тип)")
        cycle = int(item.get("cycle", 0))
        if not 0 <= cycle < cycles:
            raise CompileError(f"Вход «{name}»: цикл {cycle} вне симуляции (0…{cycles - 1})")
        value = parse_value(str(item.get("value", "")), compiled.variables[name])
        schedule.setdefault(str(cycle), []).append((name, value))
    return schedule


def simulate(source: str, language: str, cycles: int, cycle_ms: int, inputs: list[dict]) -> dict:
    """Компилирует и выполняет программу. Ошибки компиляции — в errors, выполнения — в runtime_error."""
    if not 1 <= cycles <= MAX_CYCLES:
        raise CompileError(f"Число циклов — от 1 до {MAX_CYCLES}")
    if not 1 <= cycle_ms <= 60_000:
        raise CompileError("Время цикла — от 1 до 60000 мс")
    compiled = compile_st(source, il=language == "IL")
    schedule = build_schedule(compiled, inputs, cycles)
    mark = f"@@{secrets.token_hex(8)}@@"
    run = execute(
        {"main.py": _harness(compiled, cycles, cycle_ms, schedule, mark), "program.py": compiled.code, "iec_runtime.py": RUNTIME_SOURCE}
    )
    payload = None
    for line in run["stdout"].splitlines():
        if line.startswith(mark):
            payload = json.loads(line[len(mark):])
    columns = [c.label for c in compiled.columns[:MAX_COLUMNS]]
    result = {"columns": ["Цикл", "Время"] + columns, "rows": [], "runtime_error": None,
              "timed_out": run["timed_out"], "duration_ms": run["duration_ms"]}
    if payload is not None:
        result["rows"], result["runtime_error"] = payload["rows"], payload["error"]
    elif run["timed_out"]:
        result["runtime_error"] = {"cycle": None, "line": 0, "message": "Программа выполнялась слишком долго — проверьте циклы WHILE/REPEAT/FOR"}
    else:
        tail = (run["stderr"].strip().splitlines() or ["Программа завершилась с ошибкой"])[-1]
        result["runtime_error"] = {"cycle": None, "line": 0, "message": tail}
    return result
