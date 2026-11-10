"""Typed structured IR shared by textual and graphical frontends.

Control flow is represented structurally, preserving evaluation order. IL keeps
its explicit labels and accumulator block. No executable Python is stored here.
"""
from dataclasses import dataclass, field
from .ast import Expression, SourceSpan
from .model import Pou


@dataclass
class Statement:
    kind: str
    operands: tuple
    span: SourceSpan
    origin: str = ""
    element_id: str = ""

    def __getitem__(self, index):
        return (self.kind, *self.operands, self.span.line)[index]

    def __iter__(self):
        return iter((self.kind, *self.operands, self.span.line))


@dataclass
class Module:
    units: list[Pou]
    enum_literals: dict = field(default_factory=dict)
    language: str = "ST"
    display_source: str | None = None
    origins: dict[int, str] = field(default_factory=dict)
    elements: dict[int, str] = field(default_factory=dict)
    profile: str = "educational-v2"


KINDS = {"assign", "if", "case", "for", "while", "repeat", "exit", "continue", "return", "callstmt", "il_block"}


def normalize(value):
    if isinstance(value, Expression):
        value.operands = tuple(normalize(v) for v in value.operands)
        return value
    if isinstance(value, Statement):
        value.operands = tuple(normalize(v) for v in value.operands)
        return value
    if isinstance(value, list):
        return [normalize(v) for v in value]
    if isinstance(value, tuple):
        if value and isinstance(value[0], str) and value[0] in KINDS:
            return Statement(value[0], tuple(normalize(v) for v in value[1:-1]), SourceSpan(value[-1], 1, value[-1], 2))
        return tuple(normalize(v) for v in value)
    return value


def normalize_module(module):
    for unit in module.units:
        unit.body = normalize(unit.body)
    return module
