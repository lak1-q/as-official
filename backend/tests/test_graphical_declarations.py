import pytest

from app.iec.compiler import prepare, validate
from app.iec.simulate import simulate
from app.iec.diagnostics import CompileError
from .conftest import register

FBD = {
    "variables": [{"name": "Ignored", "type": "BOOL"}],
    "declarations": "PROGRAM Calc\nVAR\n Input : REAL := 2.5; Result : REAL;\n Delay : TON; Ready : BOOL;\nEND_VAR",
    "networks": [
        {"target": "Result", "expr": {"kind": "op", "op": "ADD", "args": [{"kind": "var", "name": "Input"}, {"kind": "const", "value": "0.5"}]}},
        {"target": "Ready", "expr": {"kind": "fb", "type": "TON", "instance": "Delay", "output": "Q", "inputs": {"IN": {"kind": "const", "value": "TRUE"}, "PT": {"kind": "const", "value": "T#100ms"}}}},
    ],
}
SFC = {
    "variables": [{"name": "Ignored", "type": "BOOL"}],
    "declarations": "PROGRAM Sequence\nVAR\n Lamp : BOOL; Count : DINT := 10;\n Idle_X : BOOL; Idle_T : TIME; Work_X : BOOL; Work_T : TIME;\nEND_VAR",
    "steps": [
        {"name": "Idle", "initial": True, "actions": []},
        {"name": "Work", "actions": [{"qualifier": "N", "var": "Lamp"}, {"qualifier": "P", "code": "Count := Count + 1;"}]},
    ],
    "transitions": [{"from": "Idle", "to": "Work", "condition": "Idle_T >= T#100ms"}],
}


@pytest.mark.parametrize("language,model", [("FBD", FBD), ("SFC", SFC)])
def test_native_graphical_declarations_execute_and_match_st_view(language, model):
    module = prepare(language, model=model)
    direct = simulate(module, language, 3, 100, [])
    displayed = simulate(module.display_source, "ST", 3, 100, [])
    assert direct["runtime_error"] is None
    assert displayed["runtime_error"] is None
    assert direct["rows"] == displayed["rows"]
    assert "Ignored" not in direct["columns"]
    rows = [dict(zip(direct["columns"], row)) for row in direct["rows"]]
    if language == "FBD":
        assert rows[0]["Result"] == 3.0
        assert [row["Ready"] for row in rows] == [False, True, True]
    else:
        assert [row["Count"] for row in rows] == [10, 11, 11]
        assert [row["Lamp"] for row in rows] == [False, True, True]


@pytest.mark.parametrize("language,model", [("FBD", FBD), ("SFC", SFC)])
def test_graphical_check_reports_text_declaration_errors(client, language, model):
    headers = register(client)
    body = {"language": language, "model": {**model, "declarations": "PROGRAM Main\nVAR\n Broken BOOL;\nEND_VAR"}}
    result = client.post("/api/plc/check", headers=headers, json=body).json()
    assert not result["ok"]
    assert result["errors"][0]["line"] == 3
    assert result["errors"][0]["where"] == f"объявления {language}"
    assert result["errors"][0]["element_id"] == "declarations"


@pytest.mark.parametrize("language,model", [("FBD", FBD), ("SFC", SFC)])
def test_graphical_invalid_text_never_falls_back_to_cached_variables(language, model):
    with pytest.raises(CompileError):
        prepare(language, model={**model, "declarations": ""})


def test_fbd_explicit_fb_type_conflict_is_a_diagnostic():
    with pytest.raises(CompileError):
        prepare("FBD", model={**FBD, "declarations": FBD["declarations"].replace("Delay : TON", "Delay : BOOL")})


def test_sfc_step_state_type_conflict_is_a_diagnostic():
    with pytest.raises(CompileError):
        validate(prepare("SFC", model={**SFC, "declarations": SFC["declarations"].replace("Idle_T : TIME", "Idle_T : BOOL")}))
