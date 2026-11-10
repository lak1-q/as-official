"""Compilation metadata, independent of executable code generation."""
from dataclasses import dataclass, field
from .model import TypeSpec
from .library import FB_MEMBERS
from . import runtime as rt

@dataclass
class TraceColumn:
    label: str
    expr: str  # выражение от экземпляра программы «p»
    type: str


@dataclass
class Compiled:
    code: str
    line_map: dict[int, int]
    program: str
    columns: list[TraceColumn]
    variables: dict[str, str]  # имя переменной программы → тип (для входов)
    addresses: dict[str, str] = field(default_factory=dict)
    symbols: list[dict] = field(default_factory=list)
    input_specs: dict[str, TypeSpec] = field(default_factory=dict)
    enum_literals: dict[str, tuple] = field(default_factory=dict)


def describe(units):
    blocks = {u.name.upper(): u for u in units if u.kind == "FUNCTION_BLOCK"}
    program = next(u for u in units if u.kind == "PROGRAM")
    columns, variables = [], {}
    for decl in program.vars:
        if decl.name.startswith("_"):
            continue  # служебные переменные (детекторы фронтов, флаги SFC) в таблицу не выводим
        spec = decl.type
        label = decl.display or decl.name
        if spec.kind in ("elem", "enum"):
            columns.append(TraceColumn(label, f"p.v_{decl.name}", spec.name))
            if not decl.constant:
                variables[decl.name] = spec.name
                if decl.address:
                    variables[decl.address.lower()] = spec.name
        elif spec.kind in ("array", "struct"):
            columns.append(TraceColumn(label, f"p.v_{decl.name}", "ARRAY"))
        elif spec.name in rt.FB_OUTPUTS:
            for out in rt.FB_OUTPUTS[spec.name]:
                columns.append(TraceColumn(f"{label}.{out.upper()}", f"p.v_{decl.name}.v_{out}", FB_MEMBERS[spec.name][out]))
        else:
            for inner in blocks[spec.name].vars:
                if inner.section == "VAR_OUTPUT" and inner.type.kind == "elem":
                    columns.append(TraceColumn(f"{label}.{inner.display or inner.name}", f"p.v_{decl.name}.v_{inner.name}", inner.type.name))
    addresses = {d.address.lower(): d.name for d in program.vars if d.address and not d.constant}
    symbols = [{"name": d.display or d.name, "type": d.type.label(), "constant": d.constant, "input": d.name in variables,
                "section": d.section, "line": d.line, "address": d.address} for d in program.vars if not d.name.startswith("_")]
    input_specs = {d.name: d.type for d in program.vars if d.name in variables}
    input_specs.update({d.address.lower(): d.type for d in program.vars if d.address and not d.constant})
    return Compiled("", {}, program.name, columns, variables, addresses, symbols, input_specs)
