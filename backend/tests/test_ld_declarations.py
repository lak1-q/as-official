import pytest

from app.iec.compiler import prepare
from app.iec.simulate import simulate
from app.iec.diagnostics import CompileError
from .conftest import register


def model(declarations):
    return {"declarations": declarations, "variables": [{"name": "Ignored", "type": "BOOL"}],
            "rungs": [{"blocks": [[[{"var": "Start", "kind": "no"}]]],
                       "coil": {"var": "Timer", "kind": "ton", "pt": "T#100ms"}},
                      {"blocks": [[[{"var": "Timer.Q", "kind": "no"}]]],
                       "coil": {"var": "Motor", "kind": "out"}}]}


def test_ld_executes_text_declarations_with_initial_values_and_blocks():
    module = prepare("LD", model=model("PROGRAM Conveyor\nVAR\n Start : BOOL := TRUE;\n Motor : BOOL;\n Timer : TON;\nEND_VAR"))
    result = simulate(module, "LD", 3, 100, [])
    assert result["runtime_error"] is None
    assert result["columns"] == ["Цикл", "Время", "Start", "Motor", "Timer.Q", "Timer.ET"]
    assert result["rows"][0][3] is False
    assert result["rows"][1][3] is True


@pytest.mark.parametrize("source", ["VAR Start BOOL; END_VAR", "VAR Start : BOOL;", "", "VAR Start : BOOL; start : BOOL; END_VAR"])
def test_invalid_declarations_fail_instead_of_using_cached_variables(source):
    with pytest.raises(CompileError) as caught:
        prepare("LD", model=model(source))
    assert caught.value.element_id == "declarations"


def test_check_reports_declaration_syntax_location(client):
    headers = register(client)
    body = {"language": "LD", "model": model("PROGRAM Main\nVAR\nStart BOOL;\nEND_VAR")}
    result = client.post("/api/plc/check", headers=headers, json=body).json()
    assert not result["ok"]
    assert result["errors"][0]["line"] == 3
    assert result["errors"][0]["element_id"] == "declarations"


def test_ld_text_declarations_preserve_addresses_constants_and_st_view():
    source = "VAR CONSTANT Limit : INT := 2; END_VAR VAR Start AT %IX0.0 : BOOL := TRUE; Motor : BOOL; Timer : TON; END_VAR"
    module = prepare("LD", model=model(source))
    assert "VAR CONSTANT" in module.display_source
    assert "AT %IX0.0" in module.display_source
    direct = simulate(module, "LD", 3, 100, [])
    displayed = simulate(module.display_source, "ST", 3, 100, [])
    assert direct["rows"] == displayed["rows"]
