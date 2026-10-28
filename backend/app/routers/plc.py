"""Песочница ПЛК: программы на языках МЭК 61131-3 (ST, IL, LD, FBD, SFC) и симуляция циклов сканирования."""
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field

from ..code_runner import RunnerUnavailable
from ..deps import get_current_user
from ..iec.graphical import CONVERTERS
from ..iec.simulate import MAX_CYCLES, simulate
from ..iec.st_compiler import CompileError
from ..models import User

router = APIRouter(prefix="/api/plc", tags=["plc"])


class PlcInput(BaseModel):
    cycle: int = 0
    name: str
    value: str


class PlcRunIn(BaseModel):
    language: Literal["ST", "IL", "LD", "FBD", "SFC"]
    source: str | None = None  # текст для ST и IL
    model: dict[str, Any] | None = None  # схема для LD, FBD, SFC
    cycles: int = Field(20, ge=1, le=MAX_CYCLES)
    cycle_ms: int = Field(100, ge=1, le=60_000)
    inputs: list[PlcInput] = Field(default_factory=list, max_length=500)


@router.post("/run")
def run(body: PlcRunIn, user: User = Depends(get_current_user)) -> dict:
    """Компилирует и симулирует программу. Ошибки программы — в ответе (ok=false), а не HTTP-ошибкой."""
    st, origins = None, {}
    try:
        if body.language in CONVERTERS:
            if not body.model:
                raise CompileError("Схема пуста")
            st, origins = CONVERTERS[body.language](body.model)
            source, language = st, "ST"
        else:
            if not (body.source or "").strip():
                raise CompileError("Напишите программу")
            source, language = body.source, body.language
        result = simulate(source, language, body.cycles, body.cycle_ms, [i.model_dump() for i in body.inputs])
    except CompileError as exc:
        error = exc.to_dict()
        if origins and exc.line in origins:
            error["where"] = origins[exc.line]
        return {"ok": False, "errors": [error], "st": st}
    except RunnerUnavailable as exc:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, str(exc)) from exc
    runtime_error = result["runtime_error"]
    if runtime_error and origins and runtime_error.get("line") in origins:
        runtime_error["where"] = origins[runtime_error["line"]]
    return {"ok": True, "errors": [], "st": st, **result}
