import pytest

from app.iec.compiler import prepare, validate
from app.iec.simulate import simulate
from app.iec.diagnostics import CompileError
from .conftest import register

COUNTER = """FUNCTION_BLOCK Counter
VAR_INPUT
    Enable : BOOL;
END_VAR
VAR_OUTPUT
    Q : BOOL;
    Count : DINT;
END_VAR
VAR
    Total : DINT;
END_VAR
IF Enable THEN Total := Total + 1; END_IF;
Q := Enable;
Count := Total;
END_FUNCTION_BLOCK"""


def model():
    return {"functionBlocks": [{"source": COUNTER}], "variables": [],
            "declarations": "PROGRAM Main VAR First : COUNTER; Second : COUNTER; One : DINT; Two : DINT; END_VAR",
            "networks": [
                {"target": "One", "expr": {"kind": "fb", "type": "COUNTER", "instance": "First", "inputs": {"Enable": {"kind": "const", "value": "TRUE"}}, "output": "Count"}},
                {"target": "Two", "expr": {"kind": "fb", "type": "COUNTER", "instance": "Second", "inputs": {"Enable": {"kind": "const", "value": "FALSE"}}, "output": "Count"}},
            ]}


def test_custom_blocks_keep_independent_state_and_match_st_view():
    module = prepare("FBD", model=model())
    direct = simulate(module, "FBD", 3, 100, [])
    viewed = simulate(module.display_source, "ST", 3, 100, [])
    assert direct["runtime_error"] is None, direct
    assert direct["rows"] == viewed["rows"]
    rows = [dict(zip(direct["columns"], row)) for row in direct["rows"]]
    assert [row["One"] for row in rows] == [1, 2, 3]
    assert [row["Two"] for row in rows] == [0, 0, 0]
    assert rows[-1]["First.Count"] == 3


def test_check_describes_actual_source_ports_and_requires_auth(client):
    path = "/api/plc/fbd/blocks/check"
    assert client.post(path, json={"blocks": []}).status_code == 401
    headers = register(client)
    response = client.post(path, headers=headers, json={"blocks": [{"source": COUNTER, "name": "Wrong", "inputs": []}]}).json()
    assert response["ok"], response
    block = response["blocks"][0]
    assert block["name"] == "COUNTER"
    assert block["inputs"] == [{"name": "Enable", "type": "BOOL"}]
    assert block["outputs"] == [{"name": "Q", "type": "BOOL"}, {"name": "Count", "type": "DINT"}]


@pytest.mark.parametrize("sources", [
    [COUNTER.replace("FUNCTION_BLOCK Counter", "FUNCTION_BLOCK TON")],
    [COUNTER, COUNTER.lower()],
    ["PROGRAM Main END_PROGRAM"],
    ["FUNCTION_BLOCK Empty END_FUNCTION_BLOCK"],
    [COUNTER + "\nPROGRAM Injected END_PROGRAM"],
    [COUNTER.replace("Enable : BOOL;", "Enable BOOL;")],
])
def test_invalid_custom_definitions_are_compile_diagnostics(sources):
    with pytest.raises(CompileError):
        prepare("FBD", model={**model(), "functionBlocks": [{"source": source} for source in sources]})


def test_recursive_user_blocks_are_rejected_before_execution():
    source = COUNTER.replace("Total : DINT;", "Total : DINT; Nested : Counter;")
    with pytest.raises(CompileError, match="Рекурсивный"):
        validate(prepare("FBD", model={**model(), "functionBlocks": [{"source": source}]}))


def test_semantic_check_reports_original_block_line(client):
    headers = register(client)
    result = client.post("/api/plc/fbd/blocks/check", headers=headers, json={"blocks": [{"source": COUNTER.replace("Q := Enable;", "Q := Missing;")}]}).json()
    assert not result["ok"]
    assert result["errors"][0]["element_id"] == "functionBlocks/0"
    assert result["errors"][0]["line"] == 13


def test_runtime_error_is_attached_to_user_block(client):
    headers = register(client)
    data = model()
    data["functionBlocks"][0]["source"] = COUNTER.replace("Count := Total;", "Count := 1 / 0;")
    result = client.post("/api/plc/run", headers=headers, json={"language": "FBD", "model": data, "cycles": 2}).json()
    assert result["runtime_error"]["element_id"] == "functionBlocks/0"
    assert "COUNTER" in result["runtime_error"]["where"]


def test_unknown_custom_port_and_output_are_diagnostics():
    data = model()
    data["networks"][0]["expr"]["output"] = "Missing"
    with pytest.raises(CompileError, match="нет выхода"):
        prepare("FBD", model=data)

    data = model()
    data["networks"][0]["expr"]["inputs"]["Missing"] = {"kind": "const", "value": "TRUE"}
    with pytest.raises(CompileError, match="нет входа"):
        prepare("FBD", model=data)


def test_input_expression_default_is_evaluated_by_native_block(client):
    headers = register(client)
    code = "FUNCTION_BLOCK Scale VAR_INPUT X : REAL; Gain : REAL := 2.0 + 3.0; END_VAR VAR_OUTPUT Y : REAL; END_VAR Y := X * Gain; END_FUNCTION_BLOCK"
    checked = client.post("/api/plc/fbd/blocks/check", headers=headers, json={"blocks": [{"source": code}]}).json()
    assert checked["ok"]
    assert checked["blocks"][0]["inputs"][1]["defaultExpression"] is True
    data = {"variables": [{"name": "Out", "type": "REAL"}], "functionBlocks": [{"source": code}], "networks": [{"target": "Out", "expr": {"kind": "fb", "type": "SCALE", "instance": "S1", "output": "Y", "inputs": {"X": {"kind": "const", "value": "2.0"}}}}]}
    result = simulate(prepare("FBD", model=data), "FBD", 1, 100, [])
    assert result["runtime_error"] is None
    assert dict(zip(result["columns"], result["rows"][0]))["Out"] == 10
