"""Graph model validation helpers and compatibility ST display functions."""
import re

from . import runtime as rt
from .diagnostics import CompileError
from .st_compiler import tokenize

IDENT = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*$")
MEMBER = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)?$")
MAX_ELEMENTS = 400


class ModelError(CompileError):
    """Ошибка в схеме (до генерации ST)."""


def _ident(value, what: str) -> str:
    if not isinstance(value, str) or not IDENT.match(value):
        raise ModelError(f"{what}: «{value}» — недопустимое имя (латиница, цифры и _, не с цифры)")
    return value


def _literal(value, what: str) -> str:
    """Константа — ровно один литерал ST (TRUE, 5, 1.5, T#2s, 'текст'): лишний код в схему не протащить."""
    text = str(value).strip()
    try:
        tokens = tokenize(text)
    except CompileError as exc:
        raise ModelError(f"{what}: {exc.message}") from None
    if len(tokens) == 3 and tokens[0].kind == "op" and tokens[0].value == "-" and tokens[1].kind in ("int", "real", "time"):
        return text
    if len(tokens) != 2 or not (tokens[0].kind in ("int", "real", "time", "str") or tokens[0].value in ("TRUE", "FALSE")):
        raise ModelError(f"{what}: «{text}» — ожидалось значение, например TRUE, 5, 1.5 или T#2s")
    return text


CONTACTS = {"no", "nc", "p", "n"}
LD_BLOCKS = {name.lower(): name for name in rt.STANDARD_FBS}
COILS = {"out", "neg", "set", "reset"} | set(LD_BLOCKS)


FBD_OPS = {
    "AND": ("infix", "AND", 2), "OR": ("infix", "OR", 2), "XOR": ("infix", "XOR", 2),
    "ADD": ("infix", "+", 2), "MUL": ("infix", "*", 2), "SUB": ("binary", "-", 2), "DIV": ("binary", "/", 2),
    "MOD": ("binary", "MOD", 2), "GT": ("binary", ">", 2), "GE": ("binary", ">=", 2), "LT": ("binary", "<", 2),
    "LE": ("binary", "<=", 2), "EQ": ("binary", "=", 2), "NE": ("binary", "<>", 2),
    "NOT": ("unary", "NOT", 1), "MOVE": ("call", "MOVE", 1), "ABS": ("call", "ABS", 1),
    "MIN": ("call", "MIN", 2), "MAX": ("call", "MAX", 2), "SEL": ("call", "SEL", 3), "LIMIT": ("call", "LIMIT", 3),
}


def _display(language, model):
    from .compiler import prepare
    module = prepare(language, model=model)
    return module.display_source, module.origins


def ld_to_st(model):
    return _display("LD", model)


def fbd_to_st(model):
    return _display("FBD", model)


def sfc_to_st(model):
    return _display("SFC", model)


CONVERTERS = {"LD": ld_to_st, "FBD": fbd_to_st, "SFC": sfc_to_st}
