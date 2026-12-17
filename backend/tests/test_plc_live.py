"""Persistent worker state, live writes, lifecycle and authenticated transport."""
import time
import threading
from http.server import ThreadingHTTPServer

import pytest

from app.iec.compiler import prepare
from app.iec.live import prepare_live, parse_writes
from app.plc_sessions import sessions, TRACE_ROWS
from .conftest import register

SOURCE = """PROGRAM Main
VAR
    Count : DINT;
    Enable : BOOL := TRUE;
    Delay : TON;
END_VAR
IF Enable THEN Count := Count + 1; END_IF;
Delay(IN := Enable, PT := T#20ms);
END_PROGRAM"""


@pytest.fixture
def worker():
    compiled, files = prepare_live(prepare("ST", SOURCE), 10, [])
    key = sessions.create(files, 10)["session_id"]
    yield key, compiled
    sessions.request(key, "close")


def test_state_and_timer_persist_and_reset(worker):
    key, _ = worker
    for _ in range(3):
        state = sessions.request(key, "step")
    assert state["rows"][-1] == [2, "T#20ms", 3, True, True, "T#20ms"]
    assert sessions.request(key, "reset")["rows"] == []
    assert sessions.request(key, "step")["rows"][0][2] == 1


def test_live_write_applies_once_before_next_scan(worker):
    key, compiled = worker
    sessions.request(key, "step")
    writes = parse_writes(compiled, [{"name": "Count", "value": "40"}])
    assert sessions.request(key, "write", writes)["write_cycle"] == 1
    assert sessions.request(key, "step")["rows"][-1][2] == 41
    assert sessions.request(key, "step")["rows"][-1][2] == 42


def test_start_pause_continue_and_bounded_trace(worker):
    key, _ = worker
    sessions.request(key, "start")
    deadline = time.monotonic() + 5
    while sessions.request(key, "snapshot")["total_cycles"] <= TRACE_ROWS:
        assert time.monotonic() < deadline
        time.sleep(.02)
    paused = sessions.request(key, "pause")
    time.sleep(.04)
    assert sessions.request(key, "snapshot")["total_cycles"] == paused["total_cycles"]
    assert len(paused["rows"]) == TRACE_ROWS
    step = sessions.request(key, "step")
    assert step["total_cycles"] == paused["total_cycles"] + 1
    assert step["rows"][-1][2] == step["total_cycles"]


def test_watchdog_stops_bad_scan_with_source_line():
    source = "PROGRAM Main VAR x : INT; END_VAR WHILE TRUE DO x := x + 1; END_WHILE; END_PROGRAM"
    _, files = prepare_live(prepare("ST", source), 10, [])
    key = sessions.create(files, 10)["session_id"]
    try:
        state = sessions.request(key, "step")
        assert state["runtime_error"]["line"] == 1
        assert "лимит операций" in state["runtime_error"]["message"]
        assert not state["running"]
    finally:
        sessions.request(key, "close")


def receive_state(socket, command=None):
    for _ in range(20):
        message = socket.receive_json()
        if message["type"] == "state" and (command is None or message.get("command") == command):
            return message
        assert message["type"] != "error", message
    raise AssertionError("No command response")


def test_websocket_auth_state_writes_and_disconnect_cleanup(client):
    headers = register(client)
    token = headers["Authorization"].split()[1]
    before = set(sessions.items)
    with client.websocket_connect("/api/plc/live") as socket:
        socket.send_json({"token": token, "body": {"language": "ST", "source": SOURCE, "cycle_ms": 10}})
        assert receive_state(socket)["total_cycles"] == 0
        socket.send_json({"command": "step"})
        assert receive_state(socket, "step")["rows"][-1][2] == 1
        socket.send_json({"command": "write", "name": "Count", "value": "100"})
        assert receive_state(socket, "write")["write_cycle"] == 1
        assert socket.receive_json()["type"] == "written"
        socket.send_json({"command": "step"})
        assert receive_state(socket, "step")["rows"][-1][2] == 101
        socket.send_json({"command": "write", "name": "Count", "value": "bad"})
        assert socket.receive_json()["type"] == "error"
        socket.send_json({"command": "step"})
        assert receive_state(socket, "step")["rows"][-1][2] == 102
    deadline = time.monotonic() + 2
    while set(sessions.items) != before and time.monotonic() < deadline:
        time.sleep(.01)
    assert set(sessions.items) == before


def test_websocket_rejects_invalid_token(client):
    with client.websocket_connect("/api/plc/live") as socket:
        socket.send_json({"token": "invalid", "body": {"language": "ST", "source": SOURCE}})
        assert socket.receive_json()["type"] == "error"


def test_live_transport_isolated_between_users(client):
    tokens = [register(client, email)["Authorization"].split()[1]
              for email in ("one@example.com", "two@example.com")]
    with client.websocket_connect("/api/plc/live") as first, client.websocket_connect("/api/plc/live") as second:
        for socket, token in zip((first, second), tokens):
            socket.send_json({"token": token, "body": {"language": "ST", "source": SOURCE}})
            receive_state(socket)
        first.send_json({"command": "write", "name": "Count", "value": "50"})
        receive_state(first, "write")
        first.receive_json()
        for socket, expected in ((first, 51), (second, 1)):
            socket.send_json({"command": "step"})
            assert receive_state(socket, "step")["rows"][-1][2] == expected


def test_live_through_http_runner(client, monkeypatch):
    from app.sandbox_server import Handler
    from app.config import settings
    runner = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    thread = threading.Thread(target=runner.serve_forever, daemon=True)
    thread.start()
    monkeypatch.setattr(settings, "runner_url", f"http://127.0.0.1:{runner.server_port}")
    try:
        token = register(client)["Authorization"].split()[1]
        with client.websocket_connect("/api/plc/live") as socket:
            socket.send_json({"token": token, "body": {"language": "ST", "source": SOURCE}})
            receive_state(socket)
            socket.send_json({"command": "step"})
            assert receive_state(socket, "step")["rows"][-1][2] == 1
            socket.send_json({"command": "step"})
            assert receive_state(socket, "step")["rows"][-1][2] == 2
    finally:
        runner.shutdown()
        runner.server_close()
        thread.join()


def test_large_legacy_batch_reports_truncation_instead_of_crashing():
    from app.iec.simulate import simulate
    source = "PROGRAM Main VAR " + " ".join(f"x{i} : DINT;" for i in range(12)) + " END_VAR x0 := x0 + 1; END_PROGRAM"
    result = simulate(source, "ST", 500, 100, [])
    assert result["runtime_error"] is not None
    assert "Трасса слишком большая" in result["runtime_error"]["message"]


def test_constants_and_invalid_types_cannot_be_written():
    source = "PROGRAM Main VAR CONSTANT Limit : DINT := 5; END_VAR VAR Enabled : BOOL; END_VAR END_PROGRAM"
    compiled, _ = prepare_live(prepare("ST", source), 100, [])
    from app.iec.diagnostics import CompileError
    for name, value in (("Limit", "3"), ("Enabled", "123"), ("Missing", "TRUE")):
        with pytest.raises(CompileError):
            parse_writes(compiled, [{"name": name, "value": value}])


def test_hard_scan_timeout_kills_worker(monkeypatch):
    from app import sandbox
    code = "import sys, json, time\nfor line in sys.stdin:\n if json.loads(line)['command'] == 'scan': time.sleep(10)\n print('{}', flush=True)\n"
    key = sessions.create({"main.py": code}, 10)["session_id"]
    proc = sessions.items[key].proc
    monkeypatch.setattr(sandbox, "WALL_TIMEOUT", .1)
    try:
        state = sessions.request(key, "step")
        assert "время выполнения" in state["runtime_error"]["message"]
        proc.wait(timeout=2)
        assert proc.returncode != 0
    finally:
        sessions.request(key, "close")


def test_abandoned_session_expires(monkeypatch):
    from app import plc_sessions
    monkeypatch.setattr(plc_sessions, "IDLE_SECONDS", .05)
    _, files = prepare_live(prepare("ST", SOURCE), 10, [])
    key = sessions.create(files, 10)["session_id"]
    session = sessions.items[key]
    try:
        deadline = time.monotonic() + 2
        while not session.closed and time.monotonic() < deadline:
            time.sleep(.02)
        assert session.closed
        session.proc.wait(timeout=2)
    finally:
        sessions.request(key, "close")
