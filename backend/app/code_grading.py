"""Проверка решений задач «напиши код» тестами.

Два режима:
  function — в решении определяется функция (или класс). Тест:
               {"args": [...], "expected": ...}    — вызов function(*args);
               {"check": "код", "expected": ...}   — фрагмент кода, значение последней строки (для классов);
               вместо expected можно "raises": "ValueError" — ожидается исключение.
  io       — программа читает stdin и печатает ответ; тест: ввод и ожидаемый вывод.

Код ученика выполняется в песочнице (code_runner). Сравнение результатов — здесь, на сервере:
напечатать «пройдено» за тест можно, только выдав правильное значение.
"""
import json
import math
import secrets
from typing import Any

from .code_runner import execute

HARNESS = '''import ast, json, sys, traceback
TESTS = json.loads({tests!r})
MARK = {mark!r}
ns = {{"__name__": "__solution__"}}
try:
    with open("solution.py", encoding="utf-8") as f:
        exec(compile(f.read(), "solution.py", "exec"), ns)
except BaseException:
    traceback.print_exc(limit=-3)
    sys.exit(1)
fn = ns.get({function!r})
if not callable(fn):
    print("В решении нет функции {function}", file=sys.stderr)
    sys.exit(2)
def run_check(source):
    """Выполняет фрагмент в копии пространства имён решения; значение — последняя строка-выражение."""
    tree = ast.parse(source)
    last = tree.body.pop() if tree.body and isinstance(tree.body[-1], ast.Expr) else None
    scope = dict(ns)
    exec(compile(tree, "test", "exec"), scope)
    return eval(compile(ast.Expression(last.value), "test", "eval"), scope) if last else None
for i, test in enumerate(TESTS):
    try:
        result = run_check(test["check"]) if "check" in test else fn(*test["args"])
        line = "OK " + json.dumps(result, ensure_ascii=False, default=repr)
    except Exception as exc:
        line = "ERR " + json.dumps(type(exc).__name__ + ": " + str(exc), ensure_ascii=False)
    sys.stdout.write("\\n" + MARK + str(i) + " " + line + "\\n")
    sys.stdout.flush()
'''


def _same(got: Any, expected: Any) -> bool:
    """Сравнение результатов: числа — с допуском, списки и словари — поэлементно."""
    if isinstance(expected, bool) or isinstance(got, bool):
        return got is expected
    if isinstance(expected, (int, float)) and isinstance(got, (int, float)):
        return math.isclose(got, expected, rel_tol=1e-9, abs_tol=1e-9)
    if isinstance(expected, list) and isinstance(got, list):
        return len(got) == len(expected) and all(_same(g, e) for g, e in zip(got, expected))
    if isinstance(expected, dict) and isinstance(got, dict):
        return got.keys() == expected.keys() and all(_same(got[k], expected[k]) for k in expected)
    return got == expected


def normalize_output(text: str) -> str:
    """Вывод без хвостовых пробелов в строках и пустых строк в конце."""
    return "\n".join(line.rstrip() for line in text.replace("\r\n", "\n").split("\n")).rstrip("\n")


def _failure_reason(run: dict) -> str:
    if run["timed_out"]:
        return "Программа работала слишком долго (возможно, бесконечный цикл)"
    if run["stderr"].strip():
        return run["stderr"].strip().splitlines()[-1]
    return "Программа завершилась с ошибкой"


def _public(test: dict, result: dict) -> dict:
    """Скрытые тесты показываем без входных данных и ответа."""
    if test.get("hidden"):
        return {"ok": result["ok"], "hidden": True, "error": None if result["ok"] else "Скрытый тест не пройден"}
    return {"hidden": False, **result}


def _grade_function(function: str, tests: list[dict], code: str) -> tuple[list[dict], dict]:
    mark = f"@@{secrets.token_hex(8)}@@"
    calls = [{"check": t["check"]} if "check" in t else {"args": t["args"]} for t in tests]
    harness = HARNESS.format(tests=json.dumps(calls), mark=mark, function=function)
    run = execute({"main.py": harness, "solution.py": code})
    outputs: dict[int, str] = {}
    printed = []
    for line in run["stdout"].split("\n"):
        if line.startswith(mark):
            index, _, rest = line[len(mark):].partition(" ")
            outputs[int(index)] = rest
        else:
            printed.append(line)
    results = []
    for i, test in enumerate(tests):
        call = test["check"] if "check" in test else f"{function}({', '.join(repr(a) for a in test['args'])})"
        expected = f"исключение {test['raises']}" if "raises" in test else repr(test["expected"])
        entry = {"input": call, "expected": expected, "got": None, "error": None, "ok": False}
        raw = outputs.get(i)
        if raw is None:
            entry["error"] = _failure_reason(run)
        elif raw.startswith("ERR "):
            message = json.loads(raw[4:])
            if "raises" in test and message.split(":")[0] == test["raises"]:
                entry["got"], entry["ok"] = f"исключение {message}", True
            else:
                entry["error"] = message
        else:
            value = json.loads(raw[3:])
            entry["got"] = repr(value)
            entry["ok"] = "raises" not in test and _same(value, test["expected"])
        results.append(entry)
    run["stdout"] = "\n".join(printed).strip("\n")
    return results, run


def _grade_io(tests: list[dict], code: str) -> tuple[list[dict], dict]:
    results, last_run = [], {}
    for test in tests:
        run = execute({"main.py": code}, test.get("stdin", ""))
        last_run = run
        got = normalize_output(run["stdout"])
        entry = {"input": test.get("stdin", ""), "expected": normalize_output(test["stdout"]), "got": got, "error": None}
        entry["ok"] = not run["timed_out"] and run["exit_code"] == 0 and got == entry["expected"]
        if not entry["ok"] and (run["timed_out"] or run["exit_code"] != 0):
            entry["error"] = _failure_reason(run)
        results.append(entry)
    return results, last_run


def grade(payload: dict, answer: dict, code: str) -> dict:
    """Прогоняет все тесты задачи. Возвращает {passed, tests, stdout, stderr}."""
    tests = answer["tests"]
    if payload["mode"] == "function":
        results, run = _grade_function(payload["function"], tests, code)
    else:
        results, run = _grade_io(tests, code)
    return {
        "passed": all(r["ok"] for r in results),
        "tests": [_public(t, r) for t, r in zip(tests, results)],
        "stdout": run.get("stdout", "")[:2000],
        "stderr": run.get("stderr", "")[:2000],
    }
