import random

import pytest

from app.exercises import (
    ExerciseError,
    check_answer,
    correct_text,
    from_author,
    public_payload,
    validate_exercise,
)

SCHEME = {
    "rung": ["stop", {"parallel": [["start"], ["hold"]]}, "coil"],
    "slots": {"stop": "Стоп", "start": "Пуск", "hold": "KM", "coil": "Катушка"},
    "elements": [
        {"id": "no", "symbol": "no", "label": "НО"},
        {"id": "nc", "symbol": "nc", "label": "НЗ"},
        {"id": "coil", "symbol": "coil", "label": "Катушка"},
    ],
}


def author(type_, **kw):
    return from_author({"type": type_, "prompt": "Вопрос?", "explanation": "Потому что.", **kw})


def test_choice_checks_option_text_and_hides_answer():
    ex = author("choice", options=["верно", "неверно 1", "неверно 2"], correct=0)
    assert "correct" not in public_payload("choice", ex["payload"])
    assert check_answer("choice", ex["payload"], ex["answer"], {"choice": "верно"})
    assert not check_answer("choice", ex["payload"], ex["answer"], {"choice": "неверно 1"})
    assert not check_answer("choice", ex["payload"], ex["answer"], {"choice": 0})  # индекс не принимается


def test_choice_options_are_shuffled_but_same_set():
    ex = author("choice", options=["a", "b", "c", "d"], correct=0)
    seen = {tuple(public_payload("choice", ex["payload"], random.Random(i))["options"]) for i in range(30)}
    assert len(seen) > 1
    assert all(sorted(s) == ["a", "b", "c", "d"] for s in seen)


def test_matching():
    ex = author("matching", pairs=[["a", "1"], ["b", "2"], ["c", "3"]])
    public = public_payload("matching", ex["payload"], random.Random(1))
    assert sorted(public["right"]) == ["1", "2", "3"]
    assert check_answer("matching", ex["payload"], ex["answer"], {"pairs": {"a": "1", "b": "2", "c": "3"}})
    assert not check_answer("matching", ex["payload"], ex["answer"], {"pairs": {"a": "2", "b": "1", "c": "3"}})


def test_ordering_never_returns_solved_order():
    ex = author("ordering", items=["1", "2", "3", "4"])
    for seed in range(50):
        assert public_payload("ordering", ex["payload"], random.Random(seed))["items"] != ["1", "2", "3", "4"]
    assert check_answer("ordering", ex["payload"], ex["answer"], {"order": ["1", "2", "3", "4"]})
    assert not check_answer("ordering", ex["payload"], ex["answer"], {"order": ["2", "1", "3", "4"]})


def test_build_scheme():
    ex = author("build_scheme", answer={"stop": "nc", "start": "no", "hold": "no", "coil": "coil"}, **SCHEME)
    good = {"slots": {"stop": "nc", "start": "no", "hold": "no", "coil": "coil"}}
    bad = {"slots": {"stop": "no", "start": "no", "hold": "no", "coil": "coil"}}
    assert check_answer("build_scheme", ex["payload"], ex["answer"], good)
    assert not check_answer("build_scheme", ex["payload"], ex["answer"], bad)
    assert "Стоп: НЗ" in correct_text("build_scheme", ex["payload"], ex["answer"])


def test_find_error_items_and_scheme():
    ex = author("find_error", items=["a", "b", "c"], error=1)
    assert check_answer("find_error", ex["payload"], ex["answer"], {"target": "i1"})
    assert not check_answer("find_error", ex["payload"], ex["answer"], {"target": "i0"})
    assert correct_text("find_error", ex["payload"], ex["answer"]) == "b"

    filled = {"stop": "no", "start": "no", "hold": "no", "coil": "coil"}
    ex = author("find_error", error="stop", filled=filled, **SCHEME)
    assert check_answer("find_error", ex["payload"], ex["answer"], {"target": "stop"})


def test_garbage_answers_are_wrong_not_errors():
    ex = author("choice", options=["a", "b"], correct=0)
    assert not check_answer("choice", ex["payload"], ex["answer"], {})
    assert not check_answer("choice", ex["payload"], ex["answer"], "строка")  # type: ignore[arg-type]


@pytest.mark.parametrize(
    "type_, extra",
    [
        ("choice", {"options": ["only one"], "correct": 0}),
        ("choice", {"options": ["a", "a"], "correct": 0}),
        ("choice", {"options": ["a", "b"], "correct": 5}),
        ("matching", {"pairs": [["a", "1"], ["b", "1"]]}),
        ("ordering", {"items": ["x"]}),
        ("find_error", {"items": ["a", "b"], "error": 9}),
        ("build_scheme", {**SCHEME, "answer": {"stop": "nc"}}),
        ("build_scheme", {**SCHEME, "answer": {"stop": "zzz", "start": "no", "hold": "no", "coil": "coil"}}),
    ],
)
def test_invalid_exercises_are_rejected(type_, extra):
    with pytest.raises(ExerciseError):
        author(type_, **extra)


def test_unknown_type_and_missing_prompt():
    with pytest.raises(ExerciseError):
        validate_exercise("nope", {"prompt": "x"}, {})
    with pytest.raises(ExerciseError):
        validate_exercise("choice", {"options": ["a", "b"]}, {"correct": 0})


def test_circuit_scheme_with_rails_and_polarity():
    circuit = {
        "rails": ["+5 В", "0 В"],
        "rung": ["lim", "ind"],
        "slots": {"lim": "Ограничение тока", "ind": "Индикатор"},
        "elements": [
            {"id": "r", "symbol": "resistor", "label": "Резистор"},
            {"id": "led", "symbol": "led", "label": "Светодиод (анод слева)"},
            {"id": "led_r", "symbol": "led_rev", "label": "Светодиод (анод справа)"},
        ],
    }
    ex = author("build_scheme", answer={"lim": "r", "ind": "led"}, **circuit)
    public = public_payload(ex["type"], ex["payload"])
    assert public["rails"] == ["+5 В", "0 В"]  # подписи шин доходят до клиента
    assert check_answer(ex["type"], ex["payload"], ex["answer"], {"slots": {"lim": "r", "ind": "led"}})
    # светодиод той же формы, но развёрнутый, — ошибка
    assert not check_answer(ex["type"], ex["payload"], ex["answer"], {"slots": {"lim": "r", "ind": "led_r"}})
    assert "Светодиод (анод слева)" in correct_text(ex["type"], ex["payload"], ex["answer"])

    for bad_rails in (["+5 В"], ["+5 В", ""], ["+5 В", "очень длинная подпись"], "+5 В"):
        with pytest.raises(ExerciseError, match="rails"):
            author("build_scheme", answer={"lim": "r", "ind": "led"}, **{**circuit, "rails": bad_rails})
    with pytest.raises(ExerciseError, match="символ"):
        author("build_scheme", answer={"lim": "r", "ind": "led"},
               **{**circuit, "elements": [*circuit["elements"], {"id": "q", "symbol": "transistor", "label": "Транзистор"}]})
