"""Python backend for validated structured IEC IR."""
from dataclasses import dataclass
from . import runtime as rt
from .ast import Expression
from .model import TypeSpec, Pou, ELEMENTARY
from .diagnostics import CompileError
from .library import STD_FUNCTIONS, STD_PARAMS, FB_MEMBERS, CONVERSION
from .artifact import Compiled, describe

PY_OPS = {"=": "==", "<>": "!=", "<": "<", ">": ">", "<=": "<=", ">=": ">=", "+": "+", "-": "-", "*": "*"}
RT_OPS = {"OR": "rt.or_", "XOR": "rt.xor", "AND": "rt.and_", "/": "rt.div", "MOD": "rt.mod", "**": "rt.power"}


@dataclass
class Symbol:
    py: str  # выражение Python для доступа
    type: TypeSpec
    constant: bool = False


class Generator:
    def __init__(self, units: list[Pou]):
        self.units = units
        self.lines: list[str] = ["import iec_runtime as rt", ""]
        self.line_map: dict[int, int] = {}
        self.functions = {u.name.upper(): u for u in units if u.kind == "FUNCTION"}
        self.blocks = {u.name.upper(): u for u in units if u.kind == "FUNCTION_BLOCK"}
        self.temp = 0
        self.loops: list[str | None] = []  # код приращения для CONTINUE во FOR

    def emit(self, text: str, indent: int, st_line: int = 0) -> None:
        self.lines.append("    " * indent + text)
        if st_line:
            self.line_map[len(self.lines)] = st_line

    def fresh(self) -> str:
        self.temp += 1
        return f"_t{self.temp}"

    # ---------------------------------------------------------------- типы и переменные
    def check_type(self, spec: TypeSpec, line: int) -> None:
        sizes = {}
        def size(item):
            if id(item) in sizes:
                return sizes[id(item)]
            if item.kind == "array":
                result = (item.high - item.low + 1) * size(item.elem)
            elif item.kind == "struct":
                result = 0
                for inner in item.fields.values():
                    result += size(inner)
                    if result > 50_000:
                        break
            else:
                result = 1
            sizes[id(item)] = result
            return result
        if size(spec) > 50_000:
            raise CompileError("Тип содержит больше 50000 элементов", line)
        if spec.kind == "struct":
            for inner in spec.fields.values():
                self.check_type(inner, line)
        if spec.kind == "array":
            self.check_type(spec.elem, line)
            if spec.elem.kind == "fb":
                raise CompileError("Массивы функциональных блоков не поддерживаются", line)
        elif spec.kind == "fb" and spec.name not in rt.STANDARD_FBS and spec.name not in self.blocks:
            raise CompileError(f"Неизвестный тип {spec.name}", line)

    def initial(self, spec: TypeSpec, init, scope: dict, line: int) -> str:
        if spec.kind == "struct":
            if init is not None:
                raise CompileError("Инициализируйте поля структуры отдельными присваиваниями", line)
            return "{" + ", ".join(f"{name!r}: {self.initial(t, None, scope, line)}" for name, t in spec.fields.items()) + "}"
        if spec.kind == "enum":
            return repr(spec.values[0]) if init is None else self.wrapped(self.expr(init, scope), spec)
        if spec.kind == "fb":
            if init is not None:
                raise CompileError("Экземпляру блока нельзя задать начальное значение", line)
            return f"rt.{spec.name}()" if spec.name in rt.STANDARD_FBS else f"FB_{spec.name}({self.context_expr})"
        if spec.kind == "array":
            size = spec.high - spec.low + 1
            if init is None:
                return f"[{self.initial(spec.elem, None, scope, line)} for _ in range({size})]"
            if init[0] != "list":
                raise CompileError("Массив инициализируется списком в квадратных скобках", line)
            items = [self.wrapped(self.expr(e, scope), spec.elem) for e in init[1]]
            if len(items) > size:
                raise CompileError("В инициализаторе больше элементов, чем в массиве", line)
            items += [self.initial(spec.elem, None, scope, line)] * (size - len(items))
            return "[" + ", ".join(items) + "]"
        if init is None:
            return repr(rt.default(spec.name))
        if init[0] == "list":
            raise CompileError("Список значений допустим только для массива", line)
        return self.wrapped(self.expr(init, scope), spec)

    @staticmethod
    def wrapped(code: str, spec: TypeSpec | None) -> str:
        if spec and spec.kind == "enum":
            return f"rt.enum_value({code}, {spec.values!r})"
        if spec and spec.kind in ("array", "struct"):
            return f"rt.copy_value({code})"
        if spec is None or spec.kind != "elem":
            return code
        wrapped = f"rt.wrap({code}, {spec.name!r})"
        return f"({wrapped})[:{spec.length}]" if spec.name == "STRING" and spec.length is not None else wrapped

    def declare(self, pou: Pou, prefix: str) -> dict[str, Symbol]:
        scope: dict[str, Symbol] = {}
        for decl in pou.vars:
            if decl.name in scope:
                raise CompileError(f"Переменная {decl.name} объявлена дважды", decl.line)
            self.check_type(decl.type, decl.line)
            if decl.address:
                if decl.constant or decl.type.kind != "elem":
                    raise CompileError("AT требует изменяемую переменную элементарного типа", decl.line)
                try:
                    rt.address_parts(decl.address, decl.type.name)
                except rt.IecError as exc:
                    raise CompileError(str(exc), decl.line) from None
            scope[decl.name] = Symbol(f"{prefix}v_{decl.name}", decl.type, decl.constant)
        return scope

    # ---------------------------------------------------------------- единицы
    def generate(self) -> Compiled:
        for name, block in self.blocks.items():
            self.gen_block(block)
        for function in self.functions.values():
            self.gen_function(function)
        programs = [u for u in self.units if u.kind == "PROGRAM"]
        if len(programs) > 1:
            raise CompileError("Программа должна быть одна", programs[1].line)
        program = programs[0]
        self.gen_class(program, f"P_{program.name}", base="object", method="scan")
        result = describe(self.units)
        result.code = "\n".join(self.lines) + "\n"
        result.line_map = self.line_map
        return result

    def gen_class(self, pou: Pou, class_name: str, base: str, method: str) -> dict[str, Symbol]:
        self.context_expr = "self._context"
        scope = self.declare(pou, "s.")
        init_scope = {k: Symbol(v.py.replace("s.", "self.", 1), v.type, v.constant) for k, v in scope.items()}
        self.emit(f"class {class_name}({base}):", 0, pou.line)
        self.emit("def __init__(self, context=None):", 1)
        self.emit("self._context = context if context is not None else rt.ExecutionContext()", 2)
        self.emit("self._io = self._context.image", 2)
        for decl in pou.vars:
            if decl.address and decl.init is None:
                continue
            self.emit(f"self.v_{decl.name} = {self.initial(decl.type, decl.init, init_scope, decl.line)}", 2, decl.line)
        self.emit("pass", 2)
        self.emit("", 0)
        self.emit(f"def {method}(self):", 1)
        self.emit("s = self", 2)
        self.emit("rt.tick()", 2, pou.line)
        # Временные переменные (VAR_TEMP) обнуляются в начале каждого вызова.
        for decl in pou.vars:
            if decl.section == "VAR_TEMP":
                self.emit(f"s.v_{decl.name} = {self.initial(decl.type, decl.init, scope, decl.line)}", 2, decl.line)
        self.statements(pou.body, scope, 2, pou)
        self.emit("return", 2)
        self.emit("", 0)
        for decl in pou.vars:
            if not decl.address:
                continue
            self.emit("@property", 1, decl.line)
            self.emit(f"def v_{decl.name}(self):", 1)
            self.emit(f"return self._io.read({decl.address!r}, {decl.type.name!r})", 2)
            self.emit(f"@v_{decl.name}.setter", 1)
            self.emit(f"def v_{decl.name}(self, value):", 1)
            self.emit(f"self._io.write({decl.address!r}, {decl.type.name!r}, value)", 2)
        return scope

    def gen_block(self, pou: Pou) -> None:
        self.gen_class(pou, f"FB_{pou.name.upper()}", base="rt.FunctionBlock", method="body")

    def gen_function(self, pou: Pou) -> None:
        self.context_expr = "rt.current_context()"
        if any(d.address for d in pou.vars):
            raise CompileError("AT поддерживается в PROGRAM и FUNCTION_BLOCK", pou.line)
        name = pou.name.lower()
        scope = self.declare(pou, "")
        if name in scope:
            raise CompileError("Имя переменной совпадает с именем функции", pou.line)
        scope[name] = Symbol(f"v_{name}", pou.return_type)
        scope = {k: Symbol(v.py + ".value", v.type, v.constant) for k, v in scope.items()}
        inputs = [d for d in pou.vars if d.section in ("VAR_INPUT", "VAR_IN_OUT")]
        params = ", ".join(f"v_{d.name}=None" for d in inputs)
        self.emit(f"def F_{pou.name.upper()}({params}):", 0, pou.line)
        self.emit("rt.tick()", 1, pou.line)
        for d in inputs:
            if d.section == "VAR_INPUT":
                self.emit(f"v_{d.name} = rt.Cell({self.initial(d.type, d.init, scope, d.line)} if v_{d.name} is None else {self.wrapped(f'v_{d.name}', d.type)})", 1, d.line)
        for d in pou.vars:
            if d.section not in ("VAR_INPUT", "VAR_IN_OUT"):
                self.check_type(d.type, d.line)
                self.emit(f"v_{d.name} = rt.Cell({self.initial(d.type, d.init, scope, d.line)})", 1, d.line)
        self.emit(f"v_{name} = rt.Cell({self.initial(pou.return_type, None, scope, pou.line)})", 1)
        self.statements(pou.body, scope, 1, pou)
        self.emit(f"return v_{name}.value", 1)
        self.emit("", 0)

    # ---------------------------------------------------------------- операторы
    def statements(self, stmts: list, scope: dict, indent: int, pou: Pou) -> None:
        if not stmts:
            self.emit("pass", indent)
        for stmt in stmts:
            self.statement(stmt, scope, indent, pou)

    def statement(self, stmt, scope: dict, indent: int, pou: Pou) -> None:
        kind, line = stmt[0], stmt[-1]
        if kind == "assign":
            target, spec = self.lvalue(stmt[1], scope)
            self.emit(f"{target} = {self.wrapped(self.expr(stmt[2], scope), spec)}", indent, line)
        elif kind == "if":
            for i, (cond, body) in enumerate(stmt[1]):
                self.emit(f"{'if' if i == 0 else 'elif'} {self.expr(cond, scope)}:", indent, line)
                self.statements(body, scope, indent + 1, pou)
            if stmt[2]:
                self.emit("else:", indent, line)
                self.statements(stmt[2], scope, indent + 1, pou)
        elif kind == "case":
            temp = self.fresh()
            self.emit(f"{temp} = {self.expr(stmt[1], scope)}", indent, line)
            for i, (labels, body) in enumerate(stmt[2]):
                conds = []
                for label in labels:
                    if label[0] == "value":
                        conds.append(f"{temp} == {self.expr(label[1], scope)}")
                    else:
                        conds.append(f"{self.expr(label[1], scope)} <= {temp} <= {self.expr(label[2], scope)}")
                self.emit(f"{'if' if i == 0 else 'elif'} {' or '.join(conds)}:", indent, line)
                self.statements(body, scope, indent + 1, pou)
            if stmt[3]:
                self.emit("else:" if stmt[2] else "if True:", indent, line)
                self.statements(stmt[3], scope, indent + 1, pou)
        elif kind == "for":
            var, spec = self.lvalue(stmt[1], scope)
            if spec is None or spec.kind != "elem" or spec.name not in rt.INT_RANGES:
                raise CompileError("Переменная цикла FOR должна быть целой", line)
            end, step = self.fresh(), self.fresh()
            self.emit(f"{var} = {self.wrapped(self.expr(stmt[2], scope), spec)}", indent, line)
            self.emit(f"{end} = {self.expr(stmt[3], scope)}", indent, line)
            self.emit(f"{step} = {self.expr(stmt[4], scope) if stmt[4] else '1'}", indent, line)
            self.emit(f"if {step} == 0: raise rt.IecError('Шаг цикла FOR равен нулю')", indent, line)
            self.emit(f"while ({var} <= {end}) if {step} > 0 else ({var} >= {end}):", indent, line)
            self.emit("rt.tick()", indent + 1, line)
            increment = f"{var} = {var} + {step}"
            self.loops.append(increment)
            self.statements(stmt[5], scope, indent + 1, pou)
            self.loops.pop()
            self.emit(increment, indent + 1, line)
        elif kind == "while":
            self.emit(f"while {self.expr(stmt[1], scope)}:", indent, line)
            self.emit("rt.tick()", indent + 1, line)
            self.loops.append(None)
            self.statements(stmt[2], scope, indent + 1, pou)
            self.loops.pop()
        elif kind == "repeat":
            self.emit("while True:", indent, line)
            self.emit("rt.tick()", indent + 1, line)
            self.loops.append(f"if {self.expr(stmt[2], scope)}: break")
            self.statements(stmt[1], scope, indent + 1, pou)
            self.loops.pop()
            self.emit(f"if {self.expr(stmt[2], scope)}: break", indent + 1, line)
        elif kind == "exit":
            if not self.loops:
                raise CompileError("EXIT вне цикла", line)
            self.emit("break", indent, line)
        elif kind == "continue":
            if not self.loops:
                raise CompileError("CONTINUE вне цикла", line)
            if self.loops[-1]:
                self.emit(self.loops[-1], indent, line)
            self.emit("continue", indent, line)
        elif kind == "return":
            self.emit(f"return v_{pou.name.lower()}.value" if pou.kind == "FUNCTION" else "return", indent, line)
        elif kind == "callstmt":
            self.call_statement(stmt[1], scope, indent, line)
        elif kind == "il_block":
            from .il_compiler import generate_il

            generate_il(self, stmt, scope, indent)
        else:  # pragma: no cover — парсер других не создаёт
            raise CompileError(f"Неизвестный оператор {kind}", line)

    def call_statement(self, call, scope: dict, indent: int, line: int) -> None:
        _, name, args, _, outputs = call
        symbol = scope.get(name)
        if symbol and symbol.type.kind == "fb":
            members = self.fb_members(symbol.type, line)
            parts = []
            seen = set()
            for param, value in args:
                if param is None:
                    raise CompileError("Входы блока передаются по имени: T1(IN := x, PT := T#1s)", line)
                if param not in members:
                    raise CompileError(f"У блока {symbol.type.name} нет входа {param.upper()}", line)
                if param in seen:
                    raise CompileError(f"Параметр {param.upper()} задан дважды", line)
                seen.add(param)
                if self.fb_direction(symbol.type, param) == "VAR_OUTPUT":
                    raise CompileError(f"Параметр {param.upper()} — выход; используйте {param.upper()} => переменная", line)
                if self.fb_direction(symbol.type, param) == "VAR_IN_OUT":
                    parts.append(f"v_{param}={self.reference(value, scope)}")
                else:
                    parts.append(f"v_{param}={self.wrapped(self.expr(value, scope), self.member_spec(symbol.type, param, line))}")
            self.emit(f"{symbol.py}({', '.join(parts)})", indent, line)
            for param, target in outputs:
                if param not in members:
                    raise CompileError(f"У блока {symbol.type.name} нет выхода {param.upper()}", line)
                if self.fb_direction(symbol.type, param) != "VAR_OUTPUT":
                    raise CompileError(f"Параметр {param.upper()} не является выходом", line)
                if param in seen:
                    raise CompileError(f"Параметр {param.upper()} задан дважды", line)
                seen.add(param)
                lhs, spec = self.lvalue(target, scope)
                self.emit(f"{lhs} = {self.wrapped(f'{symbol.py}.v_{param}', spec)}", indent, line)
            return
        if outputs:
            raise CompileError("Выходы «=>» есть только у функциональных блоков", line)
        self.emit(self.expr(call, scope), indent, line)

    def fb_direction(self, spec: TypeSpec, member: str) -> str:
        if spec.name in rt.STANDARD_FBS:
            return "VAR_OUTPUT" if member in rt.FB_OUTPUTS[spec.name] else "VAR_INPUT"
        return next(d.section for d in self.blocks[spec.name].vars if d.name == member)

    def member_spec(self, spec, member, line):
        if spec.name in FB_MEMBERS:
            return TypeSpec("elem", FB_MEMBERS[spec.name][member])
        for decl in self.blocks[spec.name].vars:
            if decl.name == member:
                return decl.type
        raise CompileError(f"Неизвестный параметр {member}", line)

    def fb_members(self, spec: TypeSpec, line: int) -> dict[str, str]:
        if spec.name in FB_MEMBERS:
            return FB_MEMBERS[spec.name]
        block = self.blocks.get(spec.name)
        if block is None:
            raise CompileError(f"Неизвестный блок {spec.name}", line)
        return {d.name: (d.type.name if d.type.kind == "elem" else "ANY") for d in block.vars if d.section in ("VAR_INPUT", "VAR_OUTPUT", "VAR_IN_OUT")}

    def lvalue(self, node, scope: dict) -> tuple[str, TypeSpec | None]:
        kind = node[0]
        root = node
        while root[0] in ("index", "member"):
            root = root[1]
        if root[0] == "var" and root[1] in scope and scope[root[1]].constant:
            raise CompileError(f"Константу {root[1]} нельзя изменять", root[2], root[3])
        if kind == "var":
            symbol = scope.get(node[1])
            if symbol is None:
                raise CompileError(f"Переменная {node[1]} не объявлена", node[2], node[3])
            if symbol.constant:
                raise CompileError(f"Константу {node[1]} нельзя изменять", node[2], node[3])
            if symbol.type.kind == "fb":
                raise CompileError(f"{node[1]} — экземпляр блока, ему нельзя присвоить значение", node[2], node[3])
            return symbol.py, symbol.type
        if kind == "index":
            return self.index_expr(node, scope)
        if kind == "member":
            code, spec = self.member_expr(node, scope)
            return code, spec
        raise CompileError("Слева от «:=» должна быть переменная", node[-1] if isinstance(node[-1], int) else 0)

    def reference(self, node, scope):
        code, _ = self.lvalue(node, scope)
        # Индекс вычисляется один раз при привязке ссылки.
        if code.endswith("]"):
            depth = 0
            for i in range(len(code) - 1, -1, -1):
                if code[i] == "]":
                    depth += 1
                elif code[i] == "[":
                    depth -= 1
                    if depth == 0:
                        return f"rt.Ref({code[:i]}, {code[i + 1:-1]}, False)"
        base, attr = code.rsplit(".", 1)
        return f"rt.Ref({base}, {attr!r})"

    # ---------------------------------------------------------------- выражения
    def index_expr(self, node, scope: dict) -> tuple[str, TypeSpec]:
        if node[1][0] == "var" and node[1][1] not in scope:
            raise CompileError(f"Переменная {node[1][1]} не объявлена", node[1][2], node[1][3])
        if node[1][0] == "var":
            symbol = scope[node[1][1]]
            base, spec = symbol.py, symbol.type
        else:
            base, spec = self.index_expr(node[1], scope) if node[1][0] == "index" else self.member_expr(node[1], scope)
        if spec is None or spec.kind != "array":
            raise CompileError("Индекс можно брать только у массива", node[3])
        for index in node[2]:
            if spec.kind != "array":
                raise CompileError("Лишний индекс массива", node[3])
            base = f"{base}[rt.index({self.expr(index, scope)}, {spec.low}, {spec.high})]"
            spec = spec.elem
        return base, spec

    def member_expr(self, node, scope: dict) -> tuple[str, TypeSpec]:
        base = node[1]
        if base[0] in ("member", "index"):
            code, spec = self.member_expr(base, scope) if base[0] == "member" else self.index_expr(base, scope)
        elif base[0] == "var" and base[1] in scope:
            code, spec = scope[base[1]].py, scope[base[1]].type
        else:
            raise CompileError("Неизвестная переменная перед точкой", node[3])
        if spec.kind == "struct":
            if node[2] not in spec.fields:
                raise CompileError(f"У структуры нет поля {node[2]}", node[3])
            return f"{code}[{node[2]!r}]", spec.fields[node[2]]
        if spec.kind != "fb":
            raise CompileError("Обращение через точку возможно только к структуре или блоку", node[3])
        members = self.fb_members(spec, node[3])
        if node[2] not in members:
            raise CompileError(f"У блока {spec.name} нет входа или выхода {node[2].upper()}", node[3])
        return f"{code}.v_{node[2]}", self.member_spec(spec, node[2], node[3])

    def expr(self, node, scope: dict) -> str:
        kind = node[0]
        if kind == "lit":
            return repr(node[1])
        if kind == "var":
            symbol = scope.get(node[1])
            if symbol is None:
                raise CompileError(f"Переменная {node[1]} не объявлена", node[2], node[3])
            return symbol.py
        if kind == "member":
            return self.member_expr(node, scope)[0]
        if kind == "index":
            return self.index_expr(node, scope)[0]
        if kind == "un":
            inner = self.expr(node[2], scope)
            return f"rt.not_({inner})" if node[1] == "NOT" else f"(-{inner})"
        if kind == "bin":
            left, right = self.expr(node[2], scope), self.expr(node[3], scope)
            if node[1] in RT_OPS:
                return f"{RT_OPS[node[1]]}({left}, {right})"
            return f"({left} {PY_OPS[node[1]]} {right})"
        if kind == "call":
            return self.call_expr(node, scope)
        raise CompileError(f"Неизвестное выражение {kind}")  # pragma: no cover

    def call_expr(self, node, scope: dict) -> str:
        _, name, args, line, outputs = node
        upper = name.upper()
        if name in scope and scope[name].type.kind == "fb":
            raise CompileError(f"Блок {name} вызывается отдельным оператором: {name}(…);", line)
        if outputs:
            raise CompileError("Выходы «=>» есть только у функциональных блоков", line)
        values = self.ordered_args(upper, args, line, scope)
        joined = ", ".join(values)
        if upper in STD_FUNCTIONS:
            if upper in ("SHL", "SHR", "ROL", "ROR"):
                name = self.expression_type(args[0][1], scope).name
                width = {"BYTE": 8, "WORD": 16, "DWORD": 32, "LWORD": 64}.get(name, 16)
                return f"rt.{upper}({joined}, {width})"
            return f"rt.{upper}({joined})"
        conversion = CONVERSION.match(upper)
        if conversion:
            target = conversion.group(2)
            if target not in ELEMENTARY or len(values) != 1:
                raise CompileError(f"Неверное преобразование {upper}", line)
            return f"rt.CONV({joined}, {target!r})"
        if upper in self.functions:
            return f"F_{upper}({joined})"
        raise CompileError(f"Неизвестная функция {upper}", line)

    def expression_type(self, node, scope):
        if isinstance(node, Expression) and node.resolved_type is not None:
            return node.resolved_type
        if node[0] == "var":
            return scope[node[1]].type
        if node[0] == "member":
            return self.member_expr(node, scope)[1]
        if node[0] == "index":
            return self.index_expr(node, scope)[1]
        if node[0] == "lit":
            return TypeSpec("elem", node[2])
        return TypeSpec("elem", "WORD")

    def ordered_args(self, upper: str, args: list, line: int, scope: dict) -> list[str]:
        names = [param for param, _ in args if param is not None]
        if len(names) != len(set(names)):
            raise CompileError("Параметр задан дважды", line)
        if names and len(names) != len(args):
            raise CompileError("Нельзя смешивать именованные и позиционные аргументы", line)
        declarations = [d for d in self.functions[upper].vars if d.section in ("VAR_INPUT", "VAR_IN_OUT")] if upper in self.functions else []
        def argument(value, decl=None):
            return self.reference(value, scope) if decl and decl.section == "VAR_IN_OUT" else self.expr(value, scope)
        if all(param is None for param, _ in args):
            return [argument(value, declarations[i] if i < len(declarations) else None) for i, (_, value) in enumerate(args)]
        if upper in self.functions:
            order = [d.name for d in declarations]
        else:
            order = STD_PARAMS.get(upper)
        if not order:
            raise CompileError(f"У функции {upper} аргументы передаются по порядку, без имён", line)
        named = {param: value for param, value in args if param}
        unknown = set(named) - set(order)
        if unknown:
            raise CompileError(f"У функции {upper} нет параметра {sorted(unknown)[0].upper()}", line)
        if upper in self.functions:
            return [f"v_{d.name}={argument(named[d.name], d)}" for d in declarations if d.name in named]
        missing = [p for p in order if p not in named]
        if missing:
            raise CompileError(f"Не задан параметр {missing[0].upper()} функции {upper}", line)
        return [self.expr(named[p], scope) for p in order]
