"""Песочница ПЛК: программы на языках МЭК 61131-3 (ST, IL, LD, FBD, SFC) и симуляция циклов сканирования."""
import asyncio
import anyio
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, WebSocket, WebSocketDisconnect, status
from fastapi.security import HTTPAuthorizationCredentials
from pydantic import BaseModel, Field, ValidationError

from ..code_runner import RunnerUnavailable, live_request
from ..db import SessionLocal
from ..deps import get_current_user
from ..iec.compiler import prepare as prepare_ir, validate, metadata
from ..iec.simulate import MAX_CYCLES, simulate, build_schedule
from ..iec.st_compiler import CompileError, SOURCE_LIMIT
from ..models import User
from ..iec.live import prepare_live, parse_writes

router = APIRouter(prefix="/api/plc", tags=["plc"])


class PlcInput(BaseModel):
    cycle: int = 0
    name: str
    value: str


class PlcProgramIn(BaseModel):
    language: Literal["ST", "IL", "LD", "FBD", "SFC"]
    source: str | None = Field(None, max_length=SOURCE_LIMIT)  # текст для ST и IL
    model: dict[str, Any] | None = None  # схема для LD, FBD, SFC
    cycle_ms: int = Field(100, ge=1, le=60_000)
    inputs: list[PlcInput] = Field(default_factory=list, max_length=500)


class PlcRunIn(PlcProgramIn):
    cycles: int = Field(20, ge=1, le=MAX_CYCLES)


class FbdBlocksIn(BaseModel):
    blocks: list[dict[str, Any]] = Field(default_factory=list, max_length=20)


@router.post("/fbd/blocks/check")
def check_fbd_blocks(body: FbdBlocksIn, user: User = Depends(get_current_user)):
    from ..iec.custom_blocks import parse_blocks
    from ..iec.ir import Module
    from ..iec.model import Pou
    module = None
    try:
        units, descriptions = parse_blocks(body.blocks)
        check_name = "_FbdBlockCheck"
        names = {unit.name.upper() for unit in units}
        while check_name.upper() in names:
            check_name += "_"
        module = Module([Pou("PROGRAM", check_name, 1), *units])
        validate(module)
        return {"ok": True, "blocks": descriptions, "errors": []}
    except CompileError as exc:
        return {"ok": False, "blocks": [], "st": module.display_source if module else None,
                "errors": diagnostics(exc, module.display_source if module else None,
                                      module.origins if module else {}, module.elements if module else {})}


def diagnostics(exc, source, origins, elements=None):
    lines = (source or "").splitlines()
    result = []
    for item in getattr(exc, "errors", [exc]):
        error = item.to_dict()
        if 0 < item.line <= len(lines):
            error["col"] = item.col or len(lines[item.line - 1]) - len(lines[item.line - 1].lstrip()) + 1
            if not error.get("end_line"):
                error["end_line"] = item.line
                error["end_col"] = len(lines[item.line - 1]) + 1 if not item.col else min(len(lines[item.line - 1]) + 1, item.col + 1)
        if item.line in origins:
            error["where"] = origins[item.line]
        if elements and item.line in elements:
            error["element_id"] = elements[item.line]
        result.append(error)
    return result


def prepare(body):
    module = prepare_ir(body.language, body.source, body.model)
    return module


@router.post("/check")
def check(body: PlcProgramIn, user: User = Depends(get_current_user)) -> dict:
    """Проверка без выполнения: диагностики и объявления для подсказок редактора."""
    st, origins, source = None, {}, body.source
    elements = {}
    try:
        module = prepare(body)
        st, origins, elements = module.display_source, module.origins, module.elements
        source = st or body.source
        validate(module)
        compiled = metadata(module)
        build_schedule(compiled, [i.model_dump() for i in body.inputs], 2_147_483_647)
        return {"ok": True, "errors": [], "st": st, "variables": compiled.symbols}
    except CompileError as exc:
        return {"ok": False, "errors": diagnostics(exc, source, origins, elements), "st": st, "variables": []}


@router.post("/run")
def run(body: PlcRunIn, user: User = Depends(get_current_user)) -> dict:
    """Компилирует и симулирует программу. Ошибки программы — в ответе (ok=false), а не HTTP-ошибкой."""
    st, origins, source = None, {}, body.source
    elements = {}
    try:
        module = prepare(body)
        st, origins, elements = module.display_source, module.origins, module.elements
        source = st or body.source
        result = simulate(module, body.language, body.cycles, body.cycle_ms, [i.model_dump() for i in body.inputs])
    except CompileError as exc:
        return {"ok": False, "errors": diagnostics(exc, source, origins, elements), "st": st}
    except RunnerUnavailable as exc:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, str(exc)) from exc
    runtime_error = result["runtime_error"]
    if runtime_error and origins and runtime_error.get("line") in origins:
        runtime_error["where"] = origins[runtime_error["line"]]
    if runtime_error and runtime_error.get("line") in elements:
        runtime_error["element_id"] = elements[runtime_error["line"]]
    return {"ok": True, "errors": [], "st": st, **result}


def authenticate_live(token):
    if not isinstance(token, str):
        raise HTTPException(401, "Нужно войти в аккаунт")
    with SessionLocal() as db:
        return get_current_user(HTTPAuthorizationCredentials(scheme="Bearer", credentials=token), db).id


@router.websocket("/live")
async def live(socket: WebSocket):
    """One authenticated connection owns one runner session; disconnect destroys it."""
    await socket.accept()
    session_id = None
    body = module = None
    try:
        initial = await asyncio.wait_for(socket.receive_json(), timeout=10)
        if not isinstance(initial, dict):
            raise ValueError("Ожидается объект")
        await asyncio.to_thread(authenticate_live, initial.get("token"))
        body = PlcProgramIn.model_validate(initial.get("body"))
        module = await asyncio.to_thread(prepare, body)
        compiled, files = await asyncio.to_thread(prepare_live, module, body.cycle_ms,
                                                 [item.model_dump() for item in body.inputs])
        created = await asyncio.to_thread(live_request, "/sessions", {"files": files, "cycle_ms": body.cycle_ms})
        session_id = created["session_id"]
        metadata_result = {"ok": True, "errors": [], "st": module.display_source,
                           "variables": compiled.symbols,
                           "columns": ["Цикл", "Время"] + [c.label for c in compiled.columns[:60]]}

        async def send_state(state):
            error = state.get("runtime_error")
            if error:
                line = error.get("line")
                if line in module.origins:
                    error["where"] = module.origins[line]
                if line in module.elements:
                    error["element_id"] = module.elements[line]
            await socket.send_json({"type": "state", **metadata_result, **state})

        await send_state(await asyncio.to_thread(live_request, "/sessions/command",
                         {"session_id": session_id, "command": "snapshot"}))
        # Keep a single pending receive across polling ticks: cancelling receives
        # can otherwise lose a command arriving at a timeout boundary.
        receive = asyncio.create_task(socket.receive_json())
        try:
            while True:
                done, _ = await asyncio.wait({receive}, timeout=0.2)
                if done:
                    message = receive.result()
                    receive = asyncio.create_task(socket.receive_json())
                    try:
                        if not isinstance(message, dict):
                            raise ValueError("Ожидается команда")
                        command = message.get("command")
                        if command not in ("start", "pause", "step", "reset", "write"):
                            raise ValueError("Неизвестная команда")
                        data = {"session_id": session_id, "command": command}
                        if command == "write":
                            item = PlcInput.model_validate(message)
                            if len(item.name) > 200 or len(item.value) > 2000:
                                raise ValueError("Слишком длинное значение")
                            data["writes"] = parse_writes(compiled, [item.model_dump()])
                        state = await asyncio.to_thread(live_request, "/sessions/command", data)
                        state["command"] = command
                        await send_state(state)
                        if command == "write":
                            await socket.send_json({"type": "written", "name": item.name,
                                                    "cycle": state["write_cycle"]})
                    except (ValueError, CompileError, ValidationError) as exc:
                        await socket.send_json({"type": "error", "message": str(exc)})
                else:
                    state = await asyncio.to_thread(live_request, "/sessions/command",
                                                    {"session_id": session_id, "command": "snapshot"})
                    await send_state(state)
        finally:
            receive.cancel()
            await asyncio.gather(receive, return_exceptions=True)
    except WebSocketDisconnect:
        pass
    except HTTPException as exc:
        await socket.send_json({"type": "error", "message": str(exc.detail)})
        await socket.close(code=4401)
    except CompileError as exc:
        await socket.send_json({"type": "compile_error", "ok": False,
                               "errors": diagnostics(exc, (module.display_source if module else None) or (body.source if body else None),
                                                     module.origins if module else {}, module.elements if module else {}),
                               "st": module.display_source if module else None})
        await socket.close(code=1008)
    except (ValueError, RuntimeError, ValidationError, TimeoutError, OSError) as exc:
        await socket.send_json({"type": "error", "message": str(exc)})
        await socket.close(code=1011)
    finally:
        if session_id:
            with anyio.CancelScope(shield=True):
                try:
                    await anyio.to_thread.run_sync(lambda: live_request(
                        "/sessions/command", {"session_id": session_id, "command": "close"}))
                except (ValueError, RuntimeError, OSError):
                    pass
