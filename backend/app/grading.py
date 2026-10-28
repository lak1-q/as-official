"""Оценка ответа на задание любого типа. Для «напиши код» запускает тесты в песочнице."""
from fastapi import HTTPException, status

from . import code_grading, sandbox
from .code_runner import RunnerUnavailable
from .exercises import check_answer


def evaluate(type_: str, payload: dict, answer: dict, submitted: dict) -> tuple[bool, dict | None]:
    """Возвращает (верно ли, подробности проверки кода или None)."""
    if type_ != "code":
        return check_answer(type_, payload, answer, submitted), None
    code = submitted.get("code") if isinstance(submitted, dict) else None
    if not isinstance(code, str) or not code.strip():
        return False, None
    if len(code) > sandbox.CODE_LIMIT:
        raise HTTPException(422, f"Код длиннее {sandbox.CODE_LIMIT} символов")
    try:
        details = code_grading.grade(payload, answer, code)
    except RunnerUnavailable as exc:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, str(exc)) from exc
    return details["passed"], details
