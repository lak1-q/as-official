"""Языки МЭК 61131-3: компиляторы ST и IL, графические LD/FBD/SFC и симуляция циклов."""
import pytest

from app.iec.graphical import ModelError, fbd_to_st, ld_to_st, sfc_to_st
from app.iec.simulate import simulate
from app.iec.st_compiler import CompileError, compile_st

from .conftest import register


def run(source: str, cycles: int = 1, cycle_ms: int = 100, inputs=(), language: str = "ST") -> list[dict]:
    """Симуляция → список строк {столбец: значение}; при ошибке выполнения — исключение с её текстом."""
    result = simulate(source, language, cycles, cycle_ms, list(inputs))
    if result["runtime_error"]:
        raise AssertionError(result["runtime_error"])
    return [dict(zip(result["columns"], row)) for row in result["rows"]]


def program(body: str, decls: str) -> str:
    return f"PROGRAM Test\nVAR\n{decls}\nEND_VAR\n{body}\nEND_PROGRAM\n"


# ---------------------------------------------------------------- ST: выражения и типы

def test_arithmetic_follows_iec_rules():
    rows = run(program(
        "a := 7 / 2; b := -7 / 2; c := -7 MOD 2; r := 7 / 2.0; big := 32767 + 1; u := 0 - 1; w := 16#FF AND 2#1010;",
        "a, b, c : INT; r : REAL; big : INT; u : UINT; w : WORD;",
    ))
    row = rows[0]
    assert (row["a"], row["b"], row["c"]) == (3, -3, -1)  # деление к нулю, остаток со знаком делимого
    assert row["r"] == 3.5
    assert row["big"] == -32768  # переполнение INT, как в ПЛК
    assert row["u"] == 65535
    assert row["w"] == 10


def test_control_flow_loops_case_and_arrays():
    rows = run(program(
        """
        FOR i := 1 TO 5 DO arr[i] := i * i; END_FOR
        sum := 0;
        FOR i := 5 TO 1 BY -1 DO
            IF i = 2 THEN CONTINUE; END_IF
            sum := sum + arr[i];
        END_FOR
        n := 0;
        WHILE TRUE DO n := n + 1; IF n >= 3 THEN EXIT; END_IF END_WHILE
        REPEAT n := n + 10; UNTIL n > 30 END_REPEAT
        CASE n OF
            0..9: kind := 1;
            33, 34: kind := 2;
        ELSE kind := 3;
        END_CASE
        """,
        "i, sum, n, kind : INT; arr : ARRAY[1..5] OF INT;",
    ))
    row = rows[0]
    assert row["sum"] == 1 + 9 + 16 + 25 and row["n"] == 33 and row["kind"] == 2
    assert row["arr"] == "[1, 4, 9, 16, 25]"


def test_time_literals_strings_and_functions():
    row = run(program(
        "t := T#1m30s + T#250ms; s := CONCAT('Ток: ', REAL_TO_STRING(1.5)); m := MAX(3, 9, 4); l := LIMIT(MN := 0, IN := 120, MX := 100); k := REAL_TO_INT(2.6);",
        "t : TIME; s : STRING; m, l, k : INT;",
    ))[0]
    assert row["t"] == "T#1m30s250ms" and row["s"] == "Ток: 1.5" and (row["m"], row["l"], row["k"]) == (9, 100, 3)


def test_user_function_and_function_block():
    source = """
    FUNCTION Square : INT
    VAR_INPUT x : INT; END_VAR
    Square := x * x;
    END_FUNCTION

    FUNCTION_BLOCK Counter
    VAR_INPUT step : INT := 1; END_VAR
    VAR_OUTPUT value : INT; END_VAR
    value := value + step;
    END_FUNCTION_BLOCK

    PROGRAM Main
    VAR c : Counter; sq : INT; END_VAR
    c(step := 2);
    sq := Square(x := c.value);
    END_PROGRAM
    """
    rows = run(source, cycles=3)
    assert [(r["c.value"], r["sq"]) for r in rows] == [(2, 4), (4, 16), (6, 36)]


def test_case_insensitive_names_and_addresses():
    row = run(program("MOTOR := start;", "Start AT %IX0.0 : BOOL := TRUE;\nMotor AT %QX0.0 : BOOL;"))[0]
    assert row["Motor"] is True  # имена нечувствительны к регистру, в таблице — как объявлены


# ---------------------------------------------------------------- стандартные блоки и циклы

def test_timer_counter_and_edges_over_cycles():
    source = program(
        "T1(IN := Run, PT := T#300ms); Done := T1.Q;\nC1(CU := Pulse, R := Reset, PV := 2); Full := C1.Q;\nEdge(CLK := Pulse); Rise := Edge.Q;",
        "Run, Done, Pulse, Reset, Full, Rise : BOOL; T1 : TON; C1 : CTU; Edge : R_TRIG;",
    )
    inputs = [
        {"cycle": 1, "name": "Run", "value": "TRUE"},
        {"cycle": 1, "name": "Pulse", "value": "TRUE"}, {"cycle": 2, "name": "Pulse", "value": "FALSE"},
        {"cycle": 3, "name": "Pulse", "value": "TRUE"}, {"cycle": 6, "name": "Reset", "value": "TRUE"},
    ]
    rows = run(source, cycles=7, inputs=inputs)
    assert [r["Done"] for r in rows] == [False, False, False, False, True, True, True]  # 300 мс = 3 цикла по 100 мс
    assert [r["T1.ET"] for r in rows][:5] == ["T#0ms", "T#0ms", "T#100ms", "T#200ms", "T#300ms"]
    assert [r["C1.CV"] for r in rows] == [0, 1, 1, 2, 2, 2, 0]
    assert [r["Full"] for r in rows] == [False, False, False, True, True, True, False]
    assert [r["Rise"] for r in rows] == [False, True, False, True, False, False, False]


# ---------------------------------------------------------------- IL

def test_il_accumulator_jumps_and_deferred_operations():
    source = """
    PROGRAM Il
    VAR A, B, Q : BOOL; N : INT; T1 : TON; END_VAR
        LD A
        AND( B
        OR TRUE
        )
        ST Q
        LD N
        ADD 1
        ST N
        LD N
        GT 2
        JMPC skip
        CAL T1(IN := A, PT := T#1s)
    skip:
        LDN A
        STN B
    END_PROGRAM
    """
    rows = run(source, cycles=4, inputs=[{"cycle": 0, "name": "A", "value": "TRUE"}], language="IL")
    assert all(r["Q"] for r in rows) and all(r["B"] for r in rows)
    assert [r["N"] for r in rows] == [1, 2, 3, 4]
    assert [r["T1.ET"] for r in rows] == ["T#0ms", "T#100ms", "T#100ms", "T#100ms"]  # после N > 2 блок не вызывается


# ---------------------------------------------------------------- ошибки

@pytest.mark.parametrize(("source", "fragment", "line"), [
    ("PROGRAM P\nVAR x : INT; END_VAR\nx := y;\nEND_PROGRAM", "y не объявлена", 3),
    ("PROGRAM P\nVAR x : INT; END_VAR\nx := 1\nEND_PROGRAM", "Ожидалось «;»", 4),
    ("PROGRAM P\nVAR t : TON; END_VAR\nt(IN := TRUE, XX := 1);\nEND_PROGRAM", "нет входа XX", 3),
    ("PROGRAM P\nVAR x : INT; END_VAR\nIF x THEN x := 1;\nEND_PROGRAM", "END_IF", 4),
])
def test_compile_errors_point_to_line(source, fragment, line):
    with pytest.raises(CompileError) as info:
        compile_st(source)
    assert fragment in info.value.message and info.value.line == line


def test_runtime_errors_point_to_cycle_and_line():
    source = program("n := n + 1;\nIF n = 3 THEN x := 10 / zero; END_IF", "n, x, zero : INT;")
    result = simulate(source, "ST", 5, 100, [])
    assert result["runtime_error"] == {"cycle": 2, "line": 6, "message": "Деление на ноль"}
    assert len(result["rows"]) == 2  # циклы до ошибки сохранены
    looping = simulate(program("WHILE TRUE DO n := n + 1; END_WHILE", "n : INT;"), "ST", 1, 100, [])
    assert looping["timed_out"] and "долго" in looping["runtime_error"]["message"]


# ---------------------------------------------------------------- графические языки

START_STOP_LD = {
    "variables": [{"name": "Start", "type": "BOOL"}, {"name": "Stop", "type": "BOOL"}, {"name": "Motor", "type": "BOOL"}, {"name": "Lamp", "type": "BOOL"}],
    "rungs": [
        {"blocks": [[[{"var": "Stop", "kind": "nc"}]], [[{"var": "Start", "kind": "no"}], [{"var": "Motor", "kind": "no"}]]],
         "coil": {"var": "Motor", "kind": "out"}},
        {"blocks": [[[{"var": "Motor", "kind": "no"}]]], "coil": {"var": "T1", "kind": "ton", "pt": "T#200ms"}},
        {"blocks": [[[{"var": "T1.Q", "kind": "no"}]]], "coil": {"var": "Lamp", "kind": "out"}},
    ],
}
START_STOP_INPUTS = [
    {"cycle": 1, "name": "Start", "value": "TRUE"}, {"cycle": 2, "name": "Start", "value": "FALSE"},
    {"cycle": 5, "name": "Stop", "value": "TRUE"},
]


def test_ld_start_stop_with_timer():
    st, origins = ld_to_st(START_STOP_LD)
    assert "Motor := NOT Stop AND ((Start) OR (Motor));" in st  # NOT связывает сильнее AND
    rows = run(st, cycles=6, inputs=START_STOP_INPUTS)
    assert [r["Motor"] for r in rows] == [False, True, True, True, True, False]
    assert [r["Lamp"] for r in rows] == [False, False, False, True, True, False]
    assert "ступень 1" in origins.values()


def test_fbd_network_with_blocks_and_timer():
    model = {
        "variables": [{"name": "A", "type": "BOOL"}, {"name": "B", "type": "BOOL"}, {"name": "Level", "type": "INT", "init": "75"}, {"name": "Alarm", "type": "BOOL"}, {"name": "Out", "type": "BOOL"}],
        "networks": [
            {"target": "Out", "expr": {"kind": "op", "op": "AND", "args": [{"kind": "var", "name": "A"}, {"kind": "op", "op": "NOT", "args": [{"kind": "var", "name": "B"}]}]}},
            {"target": "Alarm", "expr": {"kind": "fb", "type": "TON", "instance": "Delay", "output": "Q", "inputs": {
                "IN": {"kind": "op", "op": "GT", "args": [{"kind": "var", "name": "Level"}, {"kind": "const", "value": "70"}]},
                "PT": {"kind": "const", "value": "T#100ms"}}}},
        ],
    }
    rows = run(fbd_to_st(model)[0], cycles=3, inputs=[{"cycle": 0, "name": "A", "value": "TRUE"}])
    assert [r["Out"] for r in rows] == [True, True, True]
    assert [r["Alarm"] for r in rows] == [False, True, True]


TRAFFIC_SFC = {
    "variables": [{"name": "Red", "type": "BOOL"}, {"name": "Green", "type": "BOOL"}, {"name": "Cycles", "type": "INT"}],
    "steps": [
        {"name": "Stop", "initial": True, "actions": [{"qualifier": "N", "var": "Red"}]},
        {"name": "Go", "actions": [{"qualifier": "N", "var": "Green"}, {"qualifier": "P", "code": "Cycles := Cycles + 1;"}]},
    ],
    "transitions": [
        {"from": "Stop", "to": "Go", "condition": "Stop_T >= T#200ms"},
        {"from": "Go", "to": "Stop", "condition": "Go_T >= T#100ms"},
    ],
}


def test_sfc_steps_transitions_and_actions():
    rows = run(sfc_to_st(TRAFFIC_SFC)[0], cycles=8)
    assert [r["Stop_X"] for r in rows] == [True, True, True, False, False, True, True, True]
    assert [r["Green"] for r in rows] == [not r["Red"] for r in rows]
    assert rows[-1]["Cycles"] == 1  # действие P — один раз при входе в шаг


@pytest.mark.parametrize(("converter", "model", "fragment"), [
    (ld_to_st, {"rungs": []}, "нет ни одной ступени"),
    (ld_to_st, {"rungs": [{"blocks": [], "coil": {"var": "1bad", "kind": "out"}}]}, "недопустимое имя"),
    (fbd_to_st, {"networks": [{"target": "X", "expr": {"kind": "const", "value": "1; x := 2"}}]}, "ожидалось значение"),
    (sfc_to_st, {"steps": [{"name": "A"}, {"name": "B"}]}, "Начальный шаг"),
    (sfc_to_st, {"steps": [{"name": "A", "initial": True}], "transitions": [{"from": "A", "to": "Z", "condition": "TRUE"}]}, "не найден"),
])
def test_model_errors(converter, model, fragment):
    with pytest.raises(ModelError, match=fragment):
        converter(model)


# ---------------------------------------------------------------- API

def test_api_runs_all_languages(client):
    headers = register(client)
    url = "/api/plc/run"
    st = client.post(url, headers=headers, json={"language": "ST", "source": program("x := x + 1;", "x : INT;"), "cycles": 3}).json()
    assert st["ok"] and [row[2] for row in st["rows"]] == [1, 2, 3] and st["columns"] == ["Цикл", "Время", "x"]

    ld = client.post(url, headers=headers, json={"language": "LD", "model": START_STOP_LD, "cycles": 6, "inputs": START_STOP_INPUTS}).json()
    assert ld["ok"] and "PROGRAM LD_Program" in ld["st"]

    bad = client.post(url, headers=headers, json={"language": "ST", "source": "PROGRAM P\nx := 1;\nEND_PROGRAM"}).json()
    assert bad["ok"] is False and bad["errors"][0]["line"] == 2

    # ошибка в схеме указывает на элемент: переменная Ghost не объявлена в ступени 1
    ghost = {"variables": [{"name": "Out", "type": "BOOL"}], "rungs": [{"blocks": [[[{"var": "Ghost", "kind": "no"}]]], "coil": {"var": "Out", "kind": "out"}}]}
    err = client.post(url, headers=headers, json={"language": "LD", "model": ghost}).json()
    assert err["ok"] is False and err["errors"][0]["where"] == "ступень 1" and "ghost" in err["errors"][0]["message"].lower()

    wrong_input = client.post(url, headers=headers, json={"language": "ST", "source": program("", "x : INT;"), "inputs": [{"cycle": 0, "name": "y", "value": "1"}]}).json()
    assert wrong_input["ok"] is False and "такой переменной" in wrong_input["errors"][0]["message"]
    assert client.post(url, json={"language": "ST", "source": "x"}).status_code == 401
