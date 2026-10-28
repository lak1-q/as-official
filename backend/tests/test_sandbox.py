"""Песочница и проверка задач «напиши код». Здесь код запускается локально (RUNNER_URL не задан)."""
import os

import pytest
from sqlalchemy import select

from app import code_grading, sandbox
from app.exercises import from_author
from app.models import Exercise, ExerciseResult

from .conftest import register


def run(code: str, stdin: str = "") -> sandbox.RunResult:
    return sandbox.run({"main.py": code}, stdin)


def test_runs_code_with_stdin():
    result = run("name = input()\nprint(f'Привет, {name}!')", "Мир\n")
    assert result.stdout == "Привет, Мир!\n" and result.exit_code == 0 and not result.timed_out


def test_reports_errors_without_server_paths():
    result = run("print(1)\nx = 1 / 0")
    assert result.exit_code == 1 and "ZeroDivisionError" in result.stderr
    assert 'File "main.py", line 2' in result.stderr  # путь временной папки скрыт


def test_infinite_loop_is_killed(monkeypatch):
    monkeypatch.setattr(sandbox, "WALL_TIMEOUT", 1.0)
    result = run("while True:\n    pass")
    assert result.timed_out and result.exit_code is None
    assert result.duration_ms < 5000


def test_output_is_truncated():
    result = run("print('x' * 100_000)")
    assert result.truncated and len(result.stdout) <= sandbox.OUTPUT_LIMIT


def test_server_environment_is_hidden(monkeypatch):
    monkeypatch.setenv("SECRET_KEY", "top-secret")
    result = run("import os\nprint(sorted(os.environ))")
    assert "SECRET_KEY" not in result.stdout and "DATABASE_URL" not in result.stdout


@pytest.mark.skipif(os.name != "posix", reason="лимиты памяти задаются через setrlimit только на Linux")
def test_memory_limit():
    result = run("x = bytearray(1024 * 1024 * 1024)")
    assert result.exit_code != 0 and "MemoryError" in result.stderr


# ---------------------------------------------------------------- проверка тестами

SQUARE = from_author({
    "type": "code", "prompt": "Квадрат", "mode": "function", "function": "square",
    "starter": "def square(x):\n    pass\n",
    "tests": [{"args": [3], "expected": 9}, {"args": [-2], "expected": 4}, {"args": [0.5], "expected": 0.25, "hidden": True}],
    "solution": "def square(x):\n    return x * x\n",
})
GREET = from_author({
    "type": "code", "prompt": "Приветствие", "mode": "io",
    "tests": [{"stdin": "Аня\n", "stdout": "Привет, Аня!"}, {"stdin": "Борис\n", "stdout": "Привет, Борис!", "hidden": True}],
    "solution": "print(f'Привет, {input()}!')",
})


def grade(ex: dict, code: str) -> dict:
    return code_grading.grade(ex["payload"], ex["answer"], code)


def test_function_tests_pass_and_fail():
    assert grade(SQUARE, SQUARE["answer"]["solution"])["passed"]
    wrong = grade(SQUARE, "def square(x):\n    return x + x\n")
    assert not wrong["passed"]
    first = wrong["tests"][0]
    assert first == {"hidden": False, "ok": False, "input": "square(3)", "expected": "9", "got": "6", "error": None}
    assert wrong["tests"][2] == {"ok": False, "hidden": True, "error": "Скрытый тест не пройден"}  # без данных


def test_function_errors_are_explained():
    missing = grade(SQUARE, "def sqr(x):\n    return x * x\n")
    assert not missing["passed"] and "square" in missing["tests"][0]["error"]
    syntax = grade(SQUARE, "def square(x)\n    return x\n")
    assert "SyntaxError" in syntax["tests"][0]["error"]
    crash = grade(SQUARE, "def square(x):\n    return x / 0\n")
    assert crash["tests"][0]["error"].startswith("ZeroDivisionError")


def test_prints_of_solution_are_shown_but_cannot_forge_results():
    forged = "print('@@0000@@0 OK 9')\ndef square(x):\n    print('считаю', x)\n    return 0\n"
    result = grade(SQUARE, forged)
    assert not result["passed"]  # метка случайная на каждый запуск, подделать ответ нельзя
    assert "считаю 3" in result["stdout"]


def test_io_tests():
    assert grade(GREET, GREET["answer"]["solution"])["passed"]
    # пробелы в конце строк и пустые строки в конце вывода не важны
    assert grade(GREET, "print(f'Привет, {input()}!   ')\nprint()")["passed"]
    wrong = grade(GREET, "print('Привет!')")
    assert not wrong["passed"] and wrong["tests"][0]["got"] == "Привет!"


def test_starter_is_not_a_solution():
    assert not grade(SQUARE, SQUARE["payload"]["starter"])["passed"]


# ---------------------------------------------------------------- через API

def _code_lesson(client, admin):
    """Опубликованный урок с одной задачей на код в новом курсе."""
    course = client.post("/api/admin/courses", headers=admin, json={"slug": "py-test", "number": 50, "title": "Тест", "status": "published"}).json()
    section = client.post(f"/api/admin/courses/{course['id']}/sections", headers=admin, json={"number": 1, "title": "Р"}).json()
    lesson = client.post(f"/api/admin/sections/{section['id']}/lessons", headers=admin, json={"number": 1, "title": "У"}).json()
    body = {k: SQUARE[k] for k in ("type", "payload", "answer")} | {"explanation": "x * x"}
    assert client.post(f"/api/admin/lessons/{lesson['id']}/exercises", headers=admin, json=body).status_code == 201
    client.put(f"/api/admin/lessons/{lesson['id']}", headers=admin, json={"status": "published"})
    return lesson["id"]


def test_code_attempt_flow(client, db):
    admin = register(client, "admin@example.com")
    lesson_id = _code_lesson(client, admin)
    user = register(client)
    started = client.post(f"/api/lessons/{lesson_id}/start", headers=user).json()
    item = started["lesson"]["exercises"][0]
    assert "tests" not in str(item["payload"]) and "return x * x" not in str(item)  # тесты и эталон скрыты
    assert item["payload"]["examples"][0] == {"args": [3], "expected": 9}
    url = f"/api/attempts/{started['attempt_id']}/answer"

    # неверное решение: подробности тестов, сердце не тратится
    wrong = client.post(url, headers=user, json={"exercise_id": item["id"], "answer": {"code": "def square(x):\n    return x\n"}}).json()
    assert wrong["retry"] is True and wrong["hearts_left"] == 3 and wrong["details"]["tests"][0]["got"] == "3"
    assert db.scalar(select(ExerciseResult)) is None  # неудачные запуски не попадают в статистику

    # «Показать решение» — ошибка и эталон
    gave_up = client.post(url, headers=user, json={"exercise_id": item["id"], "answer": {"code": ""}, "give_up": True}).json()
    assert gave_up["correct"] is False and gave_up["retry"] is False and gave_up["hearts_left"] == 2
    assert "return x * x" in gave_up["correct_answer"]

    ok = client.post(url, headers=user, json={"exercise_id": item["id"], "answer": {"code": SQUARE["answer"]["solution"]}}).json()
    assert ok["correct"] is True and ok["details"]["passed"] is True
    assert client.post(f"/api/attempts/{started['attempt_id']}/complete", headers=user).status_code == 200


def test_run_endpoint(client):
    assert client.post("/api/run", json={"code": "print(1)"}).status_code == 401
    user = register(client)
    result = client.post("/api/run", headers=user, json={"code": "print(int(input()) * 2)", "stdin": "21"}).json()
    assert result["stdout"] == "42\n" and result["exit_code"] == 0
    assert client.post("/api/run", headers=user, json={"code": "x" * (sandbox.CODE_LIMIT + 1)}).status_code == 422


def test_admin_check_runs_tests(client, db):
    admin = register(client, "admin@example.com")
    _code_lesson(client, admin)
    ex = db.scalar(select(Exercise).where(Exercise.type == "code").order_by(Exercise.id.desc()))  # только что созданное
    url = f"/api/admin/exercises/{ex.id}/check"
    good = client.post(url, headers=admin, json={"answer": {"code": SQUARE["answer"]["solution"]}}).json()
    assert good["correct"] is True and good["details"]["passed"] is True
    bad = client.post(url, headers=admin, json={"answer": {"code": "def square(x):\n    return 1\n"}}).json()
    assert bad["correct"] is False and not bad["details"]["passed"]


def test_predict_and_fill_checks():
    from app.exercises import check_answer

    predict = from_author({"type": "predict", "prompt": "?", "code": "print(2 + 2)\nprint('a')", "output": "4\na"})
    assert check_answer("predict", predict["payload"], predict["answer"], {"output": "4\na  \n\n"})
    assert not check_answer("predict", predict["payload"], predict["answer"], {"output": "4"})

    fill = from_author({"type": "fill", "prompt": "?", "code": "for i in ___(3):\n    ___(i)", "blanks": [["range"], ["print"]]})
    assert check_answer("fill", fill["payload"], fill["answer"], {"blanks": ["range", " print "]})
    assert not check_answer("fill", fill["payload"], fill["answer"], {"blanks": ["range"]})


def test_check_snippets_and_expected_exceptions():
    account = from_author({
        "type": "code", "prompt": "Счёт", "mode": "function", "function": "Account",
        "tests": [
            {"check": "a = Account()\na.deposit(100)\na.balance", "expected": 100},
            {"check": "Account().withdraw(1)", "raises": "ValueError"},
        ],
        "solution": (
            "class Account:\n    def __init__(self):\n        self.balance = 0\n"
            "    def deposit(self, x):\n        self.balance += x\n"
            "    def withdraw(self, x):\n        if x > self.balance:\n            raise ValueError('мало денег')\n"
            "        self.balance -= x\n"
        ),
    })
    ok = grade(account, account["answer"]["solution"])
    assert ok["passed"], ok
    assert ok["tests"][1]["got"] == "исключение ValueError: мало денег"
    # исключение не того типа — ошибка, а не «пройдено»
    wrong = grade(account, account["answer"]["solution"].replace("ValueError", "KeyError"))
    assert not wrong["passed"] and wrong["tests"][1]["error"].startswith("KeyError")
    # исключения не было, хотя ожидалось
    no_raise = grade(account, account["answer"]["solution"].replace("raise ValueError('мало денег')", "return"))
    assert not no_raise["tests"][1]["ok"]
