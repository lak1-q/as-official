"""ST view of structured IR. Its output is never parsed for execution."""
from .ast import Expression, SourceSpan
from .ir import Statement


def expression(node):
    kind = node[0]
    if kind == "lit":
        value, typ = node[1:3]
        if isinstance(value, bool):
            return "TRUE" if value else "FALSE"
        if typ == "time":
            return f"T#{value}ms"
        if isinstance(value, str):
            return "'" + value.replace("$", "$$").replace("'", "$'").replace("\n", "$N").replace("\r", "$R") + "'"
        if typ in ("REAL", "LREAL"):
            return f"{typ}#{float(value)!r}"
        return repr(value)
    if kind == "var":
        return node[1]
    if kind == "member":
        return f"{expression(node[1])}.{node[2]}"
    if kind == "index":
        return f"{expression(node[1])}[{', '.join(expression(x) for x in node[2])}]"
    if kind == "bin":
        return f"({expression(node[2])} {node[1]} {expression(node[3])})"
    if kind == "un":
        return f"{node[1]} ({expression(node[2])})"
    if kind == "list":
        return "[" + ", ".join(expression(x) for x in node[1]) + "]"
    if kind == "call":
        args = [(f"{p} := " if p else "") + expression(v) for p, v in node[2]]
        args += [f"{p} => {expression(v)}" for p, v in node[4]]
        return f"{node[1]}({', '.join(args)})"
    raise ValueError(f"Unsupported display expression: {kind}")


def render(module):
    lines, origins, elements = [], {}, {}

    def anchor(value, line):
        if isinstance(value, Statement):
            return
        if isinstance(value, Expression):
            value.span = SourceSpan(line, 1, line, len(lines[-1]) + 1)
            ops = list(value.operands)
            if value.kind == "var":
                ops[1:3] = [line, 1]
            elif value.kind in ("member", "index"):
                ops[2] = line
            elif value.kind == "call":
                ops[2] = line
            value.operands = tuple(ops)
            for v in value.operands:
                anchor(v, line)
        elif isinstance(value, (tuple, list)):
            for v in value:
                anchor(v, line)

    def add(text, node=None):
        lines.append(text)
        line = len(lines)
        if node:
            node.span = SourceSpan(line, 1, line, len(text) + 1)
            if node.origin:
                origins[line] = node.origin
            if node.element_id:
                elements[line] = node.element_id
            anchor(node.operands, line)

    def body(statements, indent=0):
        pad = "    " * indent
        for s in statements:
            k = s.kind
            if k == "assign":
                add(pad + f"{expression(s[1])} := {expression(s[2])};", s)
            elif k == "callstmt":
                add(pad + expression(s[1]) + ";", s)
            elif k == "if":
                for i, (cond, children) in enumerate(s[1]):
                    add(pad + ("IF " if i == 0 else "ELSIF ") + expression(cond) + " THEN", s if i == 0 else None)
                    body(children, indent + 1)
                if s[2]:
                    add(pad + "ELSE")
                    body(s[2], indent + 1)
                add(pad + "END_IF;")
            elif k in ("while", "for", "repeat"):
                if k == "while":
                    add(pad + "WHILE " + expression(s[1]) + " DO", s)
                    body(s[2], indent + 1)
                    add(pad + "END_WHILE;")
                elif k == "for":
                    add(pad + f"FOR {expression(s[1])} := {expression(s[2])} TO {expression(s[3])}" + (" BY " + expression(s[4]) if s[4] else "") + " DO", s)
                    body(s[5], indent + 1)
                    add(pad + "END_FOR;")
                else:
                    add(pad + "REPEAT", s)
                    body(s[1], indent + 1)
                    add(pad + "UNTIL " + expression(s[2]) + " END_REPEAT;")
            elif k == "case":
                add(pad + "CASE " + expression(s[1]) + " OF", s)
                for labels, children in s[2]:
                    add(pad + ", ".join(expression(v[1]) + (".." + expression(v[2]) if v[0] == "range" else "") for v in labels) + ":")
                    body(children, indent + 1)
                if s[3]:
                    add(pad + "ELSE")
                    body(s[3], indent + 1)
                add(pad + "END_CASE;")
            else:
                add(pad + k.upper() + ";", s)

    for unit in module.units:
        add(unit.kind + " " + unit.name)
        unit.line = len(lines)
        section = None
        for decl in unit.vars:
            group = (decl.section, decl.constant)
            if group != section:
                if section is not None:
                    add("END_VAR")
                add(decl.section + (" CONSTANT" if decl.constant else ""))
                section = group
            add(f"    {decl.display or decl.name}" + (f" AT {decl.address}" if decl.address else "") + f" : {decl.type.label()}" + (" := " + expression(decl.init) if decl.init is not None else "") + ";")
            decl.line = len(lines)
            if decl.origin:
                origins[decl.line] = decl.origin
            if decl.element_id:
                elements[decl.line] = decl.element_id
            if decl.init is not None:
                anchor(decl.init, decl.line)
        if section is None:
            add("VAR")
        add("END_VAR")
        body(unit.body)
        add("END_" + unit.kind)
    module.display_source = "\n".join(lines) + "\n"
    module.origins, module.elements = origins, elements
    return module
