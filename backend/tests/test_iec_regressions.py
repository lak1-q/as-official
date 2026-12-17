"""Регрессии семантики, ограничения выполнения и расширения учебного ПЛК."""
import random

import pytest

from app.iec.graphical import fbd_to_st, ld_to_st, ModelError
from app.iec.simulate import simulate
from app.iec.st_compiler import CompileError, compile_st
from .conftest import register
from .test_iec import program, run


@pytest.mark.parametrize("source", [
    "PROGRAM P VAR CONSTANT x : INT := 1; END_VAR x := 2; END_PROGRAM",
    program("a[1] := 2;", "a : ARRAY[1..2] OF INT;" ).replace("VAR\n", "VAR CONSTANT\n"),
    program("x := UNKNOWN#5;", "x : INT;"),
    program("x := INT#32768;", "x : INT;"),
    program("x := REAL#1e999;", "x : REAL;"),
    program("x := 2#102;", "x : INT;"),
    program("x := 8#99;", "x : INT;"),
    program("x := имя;", "x : INT;"),
    program("x := '5';", "x : INT;"),
    program("IF x THEN x := 1; END_IF", "x : INT;"),
    program("x := SQRT(1, 2);", "x : REAL;"),
    program("x := LIMIT(MN := 0, MN := 1, IN := 2, MX := 3);", "x : INT;"),
    program("x := LIMIT(0, IN := 2, MX := 3);", "x : INT;"),
    program("t(Q := TRUE);", "t : TON;"),
    program("t(IN => x);", "t : TON; x : BOOL;"),
    program("t(IN := TRUE, IN := FALSE);", "t : TON;"),
    program("x := a[1.5];", "x : INT; a : ARRAY[0..2] OF INT;"),
    program("x := a[3];", "x : INT; a : ARRAY[0..2] OF INT;"),
    program("", "a : ARRAY[0..1000, 0..1000] OF INT;"),
])
def test_invalid_programs_always_produce_compile_errors(source):
    with pytest.raises(CompileError):
        compile_st(source)


def test_repeat_continue_checks_until_before_next_iteration():
    row = run(program("REPEAT x := x + 1; IF x < 3 THEN CONTINUE; END_IF UNTIL x >= 2 END_REPEAT", "x : INT;"))[0]
    assert row["x"] == 2


def test_watchdog_preserves_completed_scans_and_points_to_loop():
    source = program("n := n + 1;\nIF n = 3 THEN WHILE TRUE DO END_WHILE END_IF", "n : INT;")
    result = simulate(source, "ST", 5, 100, [])
    assert len(result["rows"]) == 2
    assert result["timed_out"]
    assert result["runtime_error"]["cycle"] == 2
    assert result["runtime_error"]["line"] == 6
    assert "лимит операций" in result["runtime_error"]["message"]


def test_extended_types_and_value_copy():
    source = """TYPE
    State : (Idle, Running := 5, Done);
    Motor : STRUCT speed : INT; active : BOOL; END_STRUCT;
    END_TYPE
    PROGRAM Main
    VAR state : State := Idle; m, other : Motor; a : ARRAY[-1..1, 2..3] OF INT; text : STRING[3]; END_VAR
    m.speed := 10;
    other := m;
    other.speed := 20;
    a[-1, 2] := m.speed;
    state := Running;
    CASE state OF Running: m.active := TRUE; END_CASE
    text := 'abcdef';
    END_PROGRAM"""
    row = run(source)[0]
    assert row["state"] == 5
    assert row["m"] == "{speed: 10, active: True}"
    assert row["other"] == "{speed: 20, active: False}"
    assert row["a"] == "[[10, 0], [0, 0], [0, 0]]"
    assert row["text"] == "abc"


def test_in_out_references_work_in_functions_blocks_and_array_elements():
    source = """
    FUNCTION Increment : INT
    VAR_IN_OUT x : INT; END_VAR
    x := x + 1;
    Increment := x;
    END_FUNCTION
    FUNCTION_BLOCK Pair
    VAR_IN_OUT a, b : INT; END_VAR
    a := a + 1;
    b := b + a;
    END_FUNCTION_BLOCK
    PROGRAM Main
    VAR p : Pair; x, result : INT; items : ARRAY[1..2] OF INT; END_VAR
    result := Increment(x := items[1]);
    p(a := x, b := x);
    END_PROGRAM
    """
    rows = run(source, cycles=2)
    assert [r["x"] for r in rows] == [2, 6]  # Два параметра ссылаются на одну ячейку.
    assert [r["result"] for r in rows] == [1, 2]
    assert rows[-1]["items"] == "[2, 0]"


def test_address_inputs_and_string_bit_functions():
    row = run(program(
        "b := ROL(BYTE#128, 1); w := SHR(WORD#32768, 15); s := INSERT('ac', 'b', 1); n := FIND(s, 'b');",
        "input AT %IX0.0 : BOOL; b : BYTE; w : WORD; s : STRING; n : INT;",
    ), inputs=[{"cycle": 0, "name": "%IX0.0", "value": "TRUE"}])[0]
    assert row["input"] is True
    assert row["b"] == 1 and row["w"] == 1
    assert row["s"] == "abc" and row["n"] == 2


def test_process_image_shares_overlapping_bit_and_word_addresses():
    row = run(program("word := WORD#257; second := bit;", "word AT %MW0 : WORD; bit AT %MX1.0 : BOOL; second : BOOL;"))[0]
    assert row["word"] == 257 and row["bit"] is True and row["second"] is True


def test_typed_real_literal_keeps_real_division():
    assert run(program("x := 5 / REAL#2;", "x : REAL;"))[0]["x"] == 2.5


def test_run_returns_variable_metadata_for_input_suggestions():
    result = simulate(program("", "Start AT %IX0.0 : BOOL;"), "ST", 1, 100, [])
    assert result["variables"][0]["name"] == "Start"
    assert result["variables"][0]["input"] is True
    assert result["variables"][0]["address"] == "%IX0.0"


def test_enum_input_and_nested_bit_width():
    source = "TYPE State : (Idle, Active); END_TYPE\n" + program("b := ROL(INT_TO_BYTE(128), 1);", "state : State; b : BYTE;")
    row = run(source, inputs=[{"cycle": 0, "name": "state", "value": "Active"}])[0]
    assert row["state"] == 1 and row["b"] == 1


@pytest.mark.parametrize("body", ["ST x", "LD TRUE\nADD 1", "LD 1\nAND( 2", "LD 1\n)", "LD 1\nJMPC end\nend:\nST x"])
def test_il_rejects_invalid_accumulator_types_and_stacks(body):
    with pytest.raises(CompileError):
        compile_st(program(body, "x : INT;"), il=True)


def test_il_watchdog_handles_backward_jumps():
    source = program("again: LD x\nADD 1\nST x\nJMP again", "x : INT;")
    result = simulate(source, "IL", 1, 100, [])
    assert result["timed_out"] and result["runtime_error"]["line"] > 0


def test_check_collects_errors_without_executing(client):
    headers = register(client)
    source = program("x := missing;\nx := 'text';\nWHILE TRUE DO END_WHILE", "x : INT;")
    result = client.post("/api/plc/check", headers=headers, json={"language": "ST", "source": source}).json()
    assert not result["ok"]
    assert len(result["errors"]) == 2
    assert [e["line"] for e in result["errors"]] == [5, 6]
    assert all(e["end_col"] > e["col"] for e in result["errors"])
    valid = client.post("/api/plc/check", headers=headers, json={"language": "ST", "source": program("WHILE TRUE DO END_WHILE", "Start AT %IX0.0 : BOOL;")}).json()
    assert valid["ok"]
    assert valid["variables"][0]["name"] == "Start"
    assert valid["variables"][0]["address"] == "%IX0.0"
    assert client.post("/api/plc/check", json={"language": "ST", "source": source}).status_code == 401


def test_fbd_graph_orders_dependencies_and_reuses_results():
    model = {
        "variables": [{"name": n, "type": "INT"} for n in ("A", "B", "C")],
        "networks": [
            {"target": "C", "expr": {"kind": "op", "op": "ADD", "args": [{"kind": "ref", "network": "A"}, {"kind": "ref", "network": "B"}]}},
            {"target": "B", "expr": {"kind": "ref", "network": "A"}},
            {"target": "A", "expr": {"kind": "const", "value": "5"}},
        ],
    }
    st, _ = fbd_to_st(model)
    row = run(st)[0]
    assert (row["A"], row["B"], row["C"]) == (5, 5, 10)
    model["networks"][2]["expr"] = {"kind": "ref", "network": "C"}
    with pytest.raises(ModelError, match="Циклическая"):
        fbd_to_st(model)


def test_generated_st_and_il_have_identical_scan_traces():
    rng = random.Random(61131)
    for _ in range(8):
        start, step = rng.randint(-100, 100), rng.randint(1, 20)
        st = program(f"x := x + {step};", f"x : INT := {start};")
        il = program(f"LD x\nADD {step}\nST x", f"x : INT := {start};")
        assert run(st, cycles=5) == run(il, cycles=5, language="IL")


def test_start_stop_has_identical_traces_in_st_il_ld_fbd():
    variables = [{"name": n, "type": "BOOL"} for n in ("A", "B", "Q")]
    inputs = [{"cycle": cycle, "name": name, "value": value} for cycle, name, value in [
        (0, "A", "TRUE"), (1, "A", "FALSE"), (3, "B", "TRUE"), (4, "B", "FALSE"), (5, "A", "TRUE"),
    ]]
    declarations = "A, B, Q : BOOL;"
    st = program("Q := (A OR Q) AND NOT B;", declarations)
    il = program("LD A\nOR Q\nANDN B\nST Q", declarations)
    ld, _ = ld_to_st({"variables": variables, "rungs": [{
        "blocks": [[[{"var": "A", "kind": "no"}], [{"var": "Q", "kind": "no"}]], [[{"var": "B", "kind": "nc"}]]],
        "coil": {"var": "Q", "kind": "out"},
    }]})
    fbd, _ = fbd_to_st({"variables": variables, "networks": [{"target": "Q", "expr": {
        "kind": "op", "op": "AND", "args": [
            {"kind": "op", "op": "OR", "args": [{"kind": "var", "name": "A"}, {"kind": "var", "name": "Q"}]},
            {"kind": "op", "op": "NOT", "args": [{"kind": "var", "name": "B"}]},
        ],
    }}]})
    reference = run(st, cycles=6, inputs=inputs)
    assert reference == run(il, cycles=6, inputs=inputs, language="IL")
    assert reference == run(ld, cycles=6, inputs=inputs)
    assert reference == run(fbd, cycles=6, inputs=inputs)


def test_generated_malformed_expressions_never_leak_internal_exceptions():
    rng = random.Random(61131)
    alphabet = "abc_01289#'+-*/[]().;:" + "имя"
    for _ in range(200):
        expression = "".join(rng.choice(alphabet) for _ in range(rng.randint(1, 35)))
        try:
            compile_st(program(f"x := {expression};", "x : INT;"))
        except CompileError:
            pass


def test_deep_source_is_reported_as_compile_error():
    with pytest.raises(CompileError):
        compile_st(program("x := " + "(" * 150 + "1" + ")" * 150 + ";", "x : INT;"))


@pytest.mark.parametrize("value", ["'text'", "TRUE", "2#102", "1e999"])
def test_invalid_input_values_are_compile_errors(value):
    with pytest.raises(CompileError):
        simulate(program("", "x : INT;"), "ST", 1, 100, [{"cycle": 0, "name": "x", "value": value}])
