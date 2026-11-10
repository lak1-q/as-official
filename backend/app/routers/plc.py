"""Песочница ПЛК: программы на языках МЭК 61131-3 (ST, IL, LD, FBD, SFC) и симуляция циклов сканирования."""
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field

from ..code_runner import RunnerUnavailable
from ..deps import get_current_user
from ..iec.compiler import prepare as prepare_ir, validate, metadata
from ..iec.simulate import MAX_CYCLES, simulate, build_schedule
from ..iec.st_compiler import CompileError, SOURCE_LIMIT
from ..models import User

router = APIRouter(prefix="/api/plc", tags=["plc"])


class PlcInput(BaseModel):
    cycle: int = 0
    name: str
    value: str


class PlcRunIn(BaseModel):
    language: Literal["ST", "IL", "LD", "FBD", "SFC"]
    source: str | None = Field(None, max_length=SOURCE_LIMIT)  # текст для ST и IL
    model: dict[str, Any] | None = None  # схема для LD, FBD, SFC
    cycles: int = Field(20, ge=1, le=MAX_CYCLES)
    cycle_ms: int = Field(100, ge=1, le=60_000)
    inputs: list[PlcInput] = Field(default_factory=list, max_length=500)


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
def check(body: PlcRunIn, user: User = Depends(get_current_user)) -> dict:
    """Проверка без выполнения: диагностики и объявления для подсказок редактора."""
    st, origins, source = None, {}, body.source
    elements = {}
    try:
        module = prepare(body)
        st, origins, elements = module.display_source, module.origins, module.elements
        source = st or body.source
        validate(module)
        compiled = metadata(module)
        build_schedule(compiled, [i.model_dump() for i in body.inputs], body.cycles)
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
