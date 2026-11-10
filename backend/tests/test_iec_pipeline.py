"""Observable compiler contracts and direct graphical execution."""
import pytest

from app.iec.compiler import prepare, validate
from app.iec.ir import Statement
from app.iec.simulate import simulate
from app.iec.st_compiler import CompileError, Parser
from app.iec.python_backend import Generator
from app.iec.graphical import ModelError
from .test_iec import program, run, START_STOP_LD, START_STOP_INPUTS, TRAFFIC_SFC
from .conftest import register


def rows(module, cycles=1, inputs=()):
    result = simulate(module, module.language, cycles, 100, list(inputs))
    assert result["runtime_error"] is None, result
    return [dict(zip(result["columns"], row)) for row in result["rows"]]


def test_real_rounds_like_addressed_real_and_lreal_keeps_precision():
    source = program("x := x + 1.0; y := y + 1.0; z := z + 1.0;", "x : REAL := 16777216.0; y AT %MD0 : REAL := 16777216.0; z : LREAL := 16777216.0;")
    row = run(source)[0]
    assert row["x"] == row["y"] == 16777216.0
    assert row["z"] == 16777217.0


def test_sfc_time_is_current_at_transition_evaluation():
    model = {"steps": [{"name": "A", "initial": True}, {"name": "B"}], "transitions": [{"from": "A", "to": "B", "condition": "A_T >= T#100ms"}]}
    result = rows(prepare("SFC", model=model), 3)
    assert [r["B_X"] for r in result] == [False, True, True]


def test_sfc_self_transition_wins_and_pulse_runs_once_per_entry():
    model = {"variables": [{"name": "Count", "type": "INT"}], "steps": [{"name": "A", "initial": True, "actions": [{"qualifier": "P", "code": "Count := Count + 1;"}]}, {"name": "B"}], "transitions": [{"from": "A", "to": "A", "condition": "TRUE"}, {"from": "A", "to": "B", "condition": "TRUE"}]}
    result = rows(prepare("SFC", model=model), 3)
    assert all(r["A_X"] and not r["B_X"] for r in result)
    assert [r["Count"] for r in result] == [1, 2, 3]


def test_fbd_rejects_ambiguous_writers_even_with_unique_ids():
    model = {"variables": [{"name": "X", "type": "INT"}], "networks": [{"id": "first", "target": "X", "expr": {"kind": "const", "value": "1"}}, {"id": "second", "target": "X", "expr": {"kind": "const", "value": "2"}}]}
    with pytest.raises(ModelError, match="несколько сетей"):
        prepare("FBD", model=model)


FBD_MODEL = {"variables": [{"name": "X", "type": "INT"}, {"name": "Y", "type": "INT"}], "networks": [{"id": "consumer", "target": "Y", "expr": {"kind": "op", "op": "ADD", "args": [{"kind": "ref", "network": "producer"}, {"kind": "ref", "network": "producer"}]}}, {"id": "producer", "target": "X", "expr": {"kind": "const", "value": "5"}}]}


@pytest.mark.parametrize("language,model,inputs", [("LD", START_STOP_LD, START_STOP_INPUTS), ("FBD", FBD_MODEL, []), ("SFC", TRAFFIC_SFC, [])])
def test_graphs_execute_without_parsing_generated_st(monkeypatch, language, model, inputs):
    def forbidden(*args, **kwargs):
        raise AssertionError("Generated ST must not be parsed")
    monkeypatch.setattr(Parser, "parse_units", forbidden)
    module = prepare(language, model=model)
    assert all(isinstance(s, Statement) for s in module.units[0].body)
    result = rows(module, 6, inputs)
    assert len(result) == 6
    assert module.display_source.startswith("PROGRAM")
    assert module.origins and module.elements


@pytest.mark.parametrize("language,model,inputs", [("LD", START_STOP_LD, START_STOP_INPUTS), ("FBD", FBD_MODEL, []), ("SFC", TRAFFIC_SFC, [])])
def test_st_view_matches_direct_graph_trace(language, model, inputs):
    module = prepare(language, model=model)
    assert rows(module, 6, inputs) == run(module.display_source, cycles=6, inputs=inputs)


@pytest.mark.parametrize("language,source,model", [("ST", program("x := x + 1;", "x : INT;"), None), ("IL", program("LD x\nADD 1\nST x", "x : INT;"), None), ("LD", None, START_STOP_LD), ("FBD", None, FBD_MODEL), ("SFC", None, TRAFFIC_SFC)])
def test_check_does_not_generate_executable_code(client, monkeypatch, language, source, model):
    headers = register(client)
    def forbidden(*args, **kwargs):
        raise AssertionError("check called Python backend")
    monkeypatch.setattr(Generator, "generate", forbidden)
    response = client.post("/api/plc/check", headers=headers, json={"language": language, "source": source, "model": model}).json()
    assert response["ok"], response
    assert response["variables"]


def test_backend_independent_semantic_errors(monkeypatch):
    def forbidden(*args, **kwargs):
        raise AssertionError("semantic analysis called Python backend")
    monkeypatch.setattr(Generator, "generate", forbidden)
    module = prepare("ST", program("x := TRUE;\ny := FALSE;", "x, y : INT;"))
    with pytest.raises(CompileError) as error:
        validate(module)
    assert len(error.value.errors) == 2


def test_address_memory_shared_by_resource_but_fb_locals_are_separate():
    source = """FUNCTION_BLOCK Counter
VAR_OUTPUT Local : INT; END_VAR
VAR Shared AT %MW0 : INT; END_VAR
Local := Local + 1;
Shared := Shared + 1;
END_FUNCTION_BLOCK
PROGRAM Test
VAR A, B : Counter; Shared AT %MW0 : INT; END_VAR
A(); B();
END_PROGRAM"""
    result = run(source, cycles=2)
    assert [(r["A.Local"], r["B.Local"], r["Shared"]) for r in result] == [(1, 1, 2), (2, 2, 4)]
    assert run(source)[0]["Shared"] == 2


@pytest.mark.parametrize("source", ["FUNCTION F : INT F := F(); END_FUNCTION PROGRAM P VAR x : INT; END_VAR x := F(); END_PROGRAM", "FUNCTION_BLOCK B VAR child : B; END_VAR END_FUNCTION_BLOCK PROGRAM P VAR inst : B; END_VAR END_PROGRAM"])
def test_recursive_calls_and_fb_instances_fail_during_check(source):
    with pytest.raises(CompileError, match="Рекурсивный"):
        validate(prepare("ST", source))


def test_graphical_compile_and_runtime_errors_identify_elements(client):
    headers = register(client)
    model = {"variables": [{"name": "X", "type": "INT"}, {"name": "Z", "type": "INT"}], "networks": [{"id": "divide", "target": "X", "expr": {"kind": "op", "op": "DIV", "args": [{"kind": "const", "value": "1"}, {"kind": "var", "name": "Z"}]}}]}
    body = {"language": "FBD", "model": model, "cycles": 2}
    result = client.post("/api/plc/run", headers=headers, json=body).json()
    assert result["ok"], result
    assert result["runtime_error"]["element_id"] == "divide"
    assert result["runtime_error"]["where"] == "сеть 1"
    model["networks"][0]["expr"] = {"kind": "const", "value": "TRUE"}
    result = client.post("/api/plc/check", headers=headers, json=body).json()
    assert not result["ok"]
    assert result["errors"][0]["element_id"] == "divide"


def test_unsupported_graph_version_is_a_diagnostic():
    with pytest.raises(ModelError, match="версия"):
        prepare("LD", model={**START_STOP_LD, "version": 2})


@pytest.mark.parametrize("language,model", [("LD", {"rungs": [1]}), ("LD", {"rungs": [{"blocks": [1]}]}), ("FBD", {"networks": [{"expr": {"kind": "op", "inputs": [1]}}]}), ("SFC", {"steps": [{"name": "A", "actions": [1]}]})])
def test_malformed_graph_shapes_produce_diagnostics(language, model):
    with pytest.raises(ModelError):
        prepare(language, model=model)


def test_unreachable_il_calls_are_checked_without_codegen():
    source = program("JMP finish\nCAL Missing\nfinish: RET", "x : INT;")
    with pytest.raises(CompileError):
        validate(prepare("IL", source))


def test_sfc_action_syntax_error_identifies_action(client):
    headers = register(client)
    model = {"steps": [{"name": "A", "initial": True, "actions": [{"id": "broken", "qualifier": "N", "code": "IF TRUE THEN"}]}]}
    result = client.post("/api/plc/check", headers=headers, json={"language": "SFC", "model": model}).json()
    assert not result["ok"]
    assert result["errors"][0]["element_id"] == "broken"
    assert result["errors"][0]["where"] == "шаг A"
