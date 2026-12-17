"""Shared IEC types and program units."""
from dataclasses import dataclass, field
from . import runtime as rt

ELEMENTARY = set(rt.INT_RANGES) | {"BOOL", "REAL", "LREAL", "TIME", "STRING"}


@dataclass
class TypeSpec:
    kind: str
    name: str = ""
    low: int = 0
    high: int = 0
    elem: "TypeSpec | None" = None
    length: int | None = None
    fields: dict[str, "TypeSpec"] = field(default_factory=dict)
    values: tuple[int, ...] = ()

    def label(self):
        if self.kind == "array":
            return f"ARRAY[{self.low}..{self.high}] OF {self.elem.label()}"
        if self.kind == "elem" and self.name == "STRING" and self.length is not None:
            return f"STRING[{self.length}]"
        return self.name


@dataclass
class VarDecl:
    name: str
    type: TypeSpec
    init: object
    section: str
    line: int
    display: str = ""
    constant: bool = False
    address: str = ""
    origin: str = ""
    element_id: str = ""


@dataclass
class Pou:
    kind: str
    name: str
    line: int
    return_type: TypeSpec | None = None
    vars: list[VarDecl] = field(default_factory=list)
    body: list = field(default_factory=list)
