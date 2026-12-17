"""Проверка типов и интерфейсов POU до генерации исполняемого кода."""
from . import runtime as rt
from .ast import Expression
from dataclasses import dataclass
from .diagnostics import CompileError
from .model import TypeSpec, ELEMENTARY
from .library import CONVERSION, STD_PARAMS, STD_FUNCTIONS, FB_MEMBERS


class SemanticErrors(CompileError):
    def __init__(self, errors):
        first = errors[0]
        super().__init__(first.message, first.line, first.col)
        self.errors = errors


NUMERIC = set(rt.INT_RANGES) | {"REAL", "LREAL"}
ARITIES = {
    **{name: (1, 1) for name in ("ABS", "SQRT", "LN", "LOG", "EXP", "SIN", "COS", "TAN", "ASIN", "ACOS", "ATAN", "TRUNC", "MOVE", "LEN")},
    **{name: (2, 2) for name in ("LEFT", "RIGHT", "SHL", "SHR", "ROL", "ROR", "FIND")},
    **{name: (3, 3) for name in ("LIMIT", "SEL", "MID", "INSERT", "DELETE")},
    "REPLACE": (4, 4), "NOW": (0, 0), "MIN": (1, 1000), "MAX": (1, 1000),
    "MUX": (2, 1000), "CONCAT": (1, 1000),
}


def compatible(target, source):
    if target is None or source is None:
        return False
    if target.kind != "elem" or source.kind != "elem":
        return target == source
    return target.name == source.name or target.name in NUMERIC and source.name in NUMERIC


@dataclass
class Symbol:
    type: TypeSpec
    constant: bool = False


class Analyzer:
    """Проверяет IEC-программу без генерации кода и зависимости от backend."""

    def __init__(self, units):
        self.units = units
        self.functions = {u.name.upper(): u for u in units if u.kind == "FUNCTION"}
        self.blocks = {u.name.upper(): u for u in units if u.kind == "FUNCTION_BLOCK"}
        self.loops = 0
        self.errors = []
        self.current_line = 0
        self.cache = {}
        self.dependencies = {u.name.upper(): set() for u in units}
        self.current_unit = ""

    def statements(self, stmts, scope, indent, pou):
        for stmt in stmts:
            try:
                self.statement(stmt, scope, indent, pou)
            except CompileError as exc:
                if not exc.line:
                    exc.line = stmt[-1]
                self.errors.append(exc)

    def require(self, target, source, line=0):
        if not compatible(target, source):
            lhs = target.label() if target else "неизвестный тип"
            rhs = source.label() if source else "неизвестный тип"
            raise CompileError(f"Несовместимые типы: {rhs} → {lhs}; используйте явное преобразование", line or self.current_line)

    def assignable(self, target, node, scope, line=0):
        try:
            self.require(target, self.infer(node, scope), line)
        except CompileError as exc:
            self.locate(exc, node)
            raise

    @staticmethod
    def locate(exc, node):
        if isinstance(node, Expression) and not exc.end_line:
            span = node.span
            if not exc.col:
                exc.line, exc.col = span.line, span.col
            exc.end_line, exc.end_col = span.end_line, span.end_col

    def condition(self, node, scope):
        self.require(TypeSpec("elem", "BOOL"), self.infer(node, scope))

    def statement(self, stmt, scope, indent, pou):
        previous = self.current_line
        self.current_line = stmt[-1]
        try:
            kind = stmt[0]
            if kind == "assign":
                _, target = self.lvalue(stmt[1], scope)
                self.assignable(target, stmt[2], scope)
            elif kind == "if":
                for cond, _ in stmt[1]:
                    self.condition(cond, scope)
            elif kind == "while":
                self.condition(stmt[1], scope)
            elif kind == "repeat":
                self.condition(stmt[2], scope)
            elif kind == "for":
                for node in stmt[2:5]:
                    if node and self.infer(node, scope).name not in rt.INT_RANGES:
                        raise CompileError("Границы и шаг FOR должны быть целыми", stmt[-1])
            elif kind == "case":
                selector = self.infer(stmt[1], scope)
                if selector.name not in rt.INT_RANGES and selector.kind != "enum":
                    raise CompileError("Выражение CASE должно быть целым", stmt[-1])
                for labels, _ in stmt[2]:
                    for label in labels:
                        for node in label[1:]:
                            self.require(selector, self.infer(node, scope))
            elif kind == "il_block":
                self.check_il(stmt, scope)
            if kind == "if":
                for _, body in stmt[1]:
                    self.statements(body, scope, indent, pou)
                self.statements(stmt[2], scope, indent, pou)
            elif kind == "case":
                for _, body in stmt[2]:
                    self.statements(body, scope, indent, pou)
                self.statements(stmt[3], scope, indent, pou)
            elif kind in ("for", "while", "repeat"):
                if kind == "for" and self.lvalue(stmt[1], scope)[1].name not in rt.INT_RANGES:
                    raise CompileError("Переменная цикла FOR должна быть целой", self.current_line)
                body = stmt[5] if kind == "for" else stmt[2] if kind == "while" else stmt[1]
                self.loops += 1
                try:
                    self.statements(body, scope, indent, pou)
                finally:
                    self.loops -= 1
            elif kind in ("exit", "continue") and not self.loops:
                raise CompileError(f"{kind.upper()} вне цикла", self.current_line)
            elif kind == "callstmt":
                self.call_statement(stmt[1], scope, indent, self.current_line)
        finally:
            self.current_line = previous

    def initial(self, spec, init, scope, line):
        if init is None:
            return
        if spec.kind in ("struct", "fb"):
            raise CompileError("Тип требует инициализации отдельных полей", line)
        if spec.kind == "array":
            if init[0] != "list" or len(init[1]) > spec.high - spec.low + 1:
                raise CompileError("Неверный инициализатор массива", line)
            for value in init[1]:
                self.initial(spec.elem, value, scope, line)
        else:
            if init[0] == "list":
                raise CompileError("Список значений допустим только для массива", line)
            self.require(spec, self.infer(init, scope), line)

    def infer(self, node, scope):
        key = (id(node), id(scope))
        if key not in self.cache:
            try:
                self.cache[key] = self._infer(node, scope)
                if isinstance(node, Expression):
                    node.resolved_type = self.cache[key]
            except CompileError as exc:
                self.locate(exc, node)
                raise
        return self.cache[key]

    def _infer(self, node, scope):
        kind = node[0]
        if kind == "lit":
            if isinstance(node[2], TypeSpec):
                return node[2]
            return TypeSpec("elem", {"int": "DINT", "real": "LREAL", "str": "STRING", "bool": "BOOL", "time": "TIME"}.get(node[2], node[2]))
        if kind == "var":
            symbol = scope.get(node[1])
            if symbol is None:
                raise CompileError(f"Переменная {node[1]} не объявлена", node[2], node[3])
            return symbol.type
        if kind == "member":
            return self.member_expr(node, scope)[1]
        if kind == "index":
            spec = self.infer(node[1], scope)
            for index in node[2]:
                if spec.kind != "array":
                    raise CompileError("Лишний индекс массива", node[3])
                if self.infer(index, scope).name not in rt.INT_RANGES:
                    raise CompileError("Индекс массива должен быть целым", node[3])
                if index[0] == "lit" and not spec.low <= index[1] <= spec.high:
                    raise CompileError(f"Индекс {index[1]} вне границ [{spec.low}..{spec.high}]", node[3])
                spec = spec.elem
            return spec
        if kind == "un":
            spec = self.infer(node[2], scope)
            allowed = NUMERIC | {"TIME"} if node[1] == "-" else set(rt.INT_RANGES) | {"BOOL"}
            if spec.name not in allowed:
                raise CompileError(f"Оператор {node[1]} недопустим для {spec.label()}", self.current_line)
            return spec
        if kind == "bin":
            left, right = self.infer(node[2], scope), self.infer(node[3], scope)
            self.require(left, right)
            op = node[1]
            if op in ("=", "<>", "<", ">", "<=", ">="):
                return TypeSpec("elem", "BOOL")
            allowed = set(rt.INT_RANGES) | {"BOOL"} if op in ("AND", "OR", "XOR", "MOD") else NUMERIC | {"TIME"}
            if left.name not in allowed or right.name not in allowed:
                raise CompileError(f"Оператор {op} недопустим для {left.label()} и {right.label()}", self.current_line)
            if left.name in ("REAL", "LREAL") or right.name in ("REAL", "LREAL") or op == "**":
                return TypeSpec("elem", "LREAL")
            return left
        if kind == "call":
            _, name, args, line, _ = node
            upper = name.upper()
            if node[4]:
                raise CompileError("Выходы «=>» есть только у функциональных блоков", line)
            if upper in STD_PARAMS and args and all(p is not None for p, _ in args):
                self.ordered_args(upper, args, line, scope)
                named = dict(args)
                args = [(p, named[p]) for p in STD_PARAMS[upper]]
            values = [self.infer(value, scope) for _, value in args]
            # Общие проверки имён, дублей и смешанных аргументов.
            self.ordered_args(upper, args, line, scope)
            if upper in self.functions:
                self.dependencies[self.current_unit].add(upper)
                params = [d for d in self.functions[upper].vars if d.section in ("VAR_INPUT", "VAR_IN_OUT")]
                if len(args) > len(params):
                    raise CompileError(f"Слишком много аргументов {upper}", line)
                by_name = {d.name: d for d in params}
                for i, (param, _) in enumerate(args):
                    decl = by_name[param] if param else params[i]
                    self.require(decl.type, values[i], line)
                    if decl.section == "VAR_IN_OUT":
                        self.lvalue(args[i][1], scope)
                        if decl.type != values[i]:
                            raise CompileError("VAR_IN_OUT требует точного совпадения типов", line)
                supplied = {p or params[i].name for i, (p, _) in enumerate(args)}
                if any(d.section == "VAR_IN_OUT" and d.name not in supplied for d in params):
                    raise CompileError("Не задан обязательный параметр VAR_IN_OUT", line)
                return self.functions[upper].return_type
            conversion = CONVERSION.match(upper)
            if conversion:
                if conversion.group(1) not in ELEMENTARY or conversion.group(2) not in ELEMENTARY or len(args) != 1:
                    raise CompileError(f"Неверное преобразование {upper}", line)
                self.require(TypeSpec("elem", conversion.group(1)), values[0], line)
                return TypeSpec("elem", conversion.group(2))
            if upper in ARITIES:
                low, high = ARITIES[upper]
                if not low <= len(args) <= high:
                    raise CompileError(f"Неверное число аргументов {upper}: ожидается {low}" + (f"…{high}" if low != high else ""), line)
            if upper in ("CONCAT", "LEFT", "RIGHT", "MID", "INSERT", "DELETE", "REPLACE", "FIND", "LEN"):
                if upper != "CONCAT":
                    self.require(TypeSpec("elem", "STRING"), values[0], line)
                string_positions = {"INSERT": {1}, "REPLACE": {1}, "FIND": {1}}
                for i, spec in enumerate(values[1:], 1):
                    if upper == "CONCAT":
                        continue
                    if i in string_positions.get(upper, set()):
                        self.require(TypeSpec("elem", "STRING"), spec, line)
                    elif spec.name not in rt.INT_RANGES:
                        raise CompileError(f"Параметр {i + 1} {upper} должен быть целым", line)
                return TypeSpec("elem", "DINT" if upper in ("LEN", "FIND") else "STRING")
            if upper in ("SHL", "SHR", "ROL", "ROR"):
                if any(spec.name not in rt.INT_RANGES for spec in values):
                    raise CompileError(f"Аргументы {upper} должны быть целыми", line)
                return values[0]
            if upper == "NOW":
                return TypeSpec("elem", "TIME")
            if upper == "SEL":
                self.condition(args[0][1], scope)
                self.require(values[1], values[2], line)
                return values[1]
            if upper == "MUX":
                if values[0].name not in rt.INT_RANGES:
                    raise CompileError("Первый аргумент MUX должен быть целым", line)
                for spec in values[2:]:
                    self.require(values[1], spec, line)
                return values[1]
            if values:
                for spec in values:
                    if spec.name not in NUMERIC | {"TIME"} and upper != "MOVE":
                        raise CompileError(f"Аргумент {upper} должен быть числовым", line)
                if upper in ("SQRT", "LN", "LOG", "EXP", "SIN", "COS", "TAN", "ASIN", "ACOS", "ATAN"):
                    return TypeSpec("elem", "LREAL")
                return TypeSpec("elem", "DINT") if upper == "TRUNC" else values[0]
            return TypeSpec("elem", "DINT")
        raise CompileError("Неизвестный узел выражения", self.current_line)

    def call_statement(self, call, scope, indent, line):
        symbol = scope.get(call[1])
        if symbol and symbol.type.kind == "fb":
            if symbol.type.name in self.blocks:
                self.dependencies[self.current_unit].add(symbol.type.name)
            members = self.fb_members(symbol.type, line)
            for param, value in call[2]:
                if param in members:
                    spec = self.member_spec(symbol.type, param, line)
                    self.require(spec, self.infer(value, scope), line)
                    if self.fb_direction(symbol.type, param) == "VAR_IN_OUT":
                        self.lvalue(value, scope)
                        if spec != self.infer(value, scope):
                            raise CompileError("VAR_IN_OUT требует точного совпадения типов", line)
            for param, target in call[4]:
                if param in members:
                    self.require(self.infer(target, scope), self.member_spec(symbol.type, param, line), line)
            if symbol.type.name in self.blocks:
                supplied = {p for p, _ in call[2]}
                if any(d.section == "VAR_IN_OUT" and d.name not in supplied for d in self.blocks[symbol.type.name].vars):
                    raise CompileError("Не задан обязательный параметр VAR_IN_OUT", line)
            seen = set()
            for param, value in call[2] + call[4]:
                if param is None:
                    raise CompileError("Входы блока передаются по имени", line)
                if param in seen:
                    raise CompileError(f"Параметр {param.upper()} задан дважды", line)
                seen.add(param)
                if param not in members:
                    direction = "входа" if (param, value) in call[2] else "выхода"
                    raise CompileError(f"У блока {symbol.type.name} нет {direction} {param.upper()}", line)
            for param, _ in call[2]:
                if self.fb_direction(symbol.type, param) == "VAR_OUTPUT":
                    raise CompileError(f"Параметр {param.upper()} — выход; используйте {param.upper()} => переменная", line)
            for param, target in call[4]:
                if self.fb_direction(symbol.type, param) != "VAR_OUTPUT":
                    raise CompileError(f"Параметр {param.upper()} не является выходом", line)
                self.lvalue(target, scope)
        else:
            self.infer(call, scope)

    def ordered_args(self, upper, args, line, scope):
        names = [p for p, _ in args if p is not None]
        if len(names) != len(set(names)):
            raise CompileError("Параметр задан дважды", line)
        if names and len(names) != len(args):
            raise CompileError("Нельзя смешивать именованные и позиционные аргументы", line)
        if upper not in self.functions and upper not in STD_FUNCTIONS and not CONVERSION.match(upper):
            raise CompileError(f"Неизвестная функция {upper}", line)
        if not names:
            return
        order = [d.name for d in self.functions[upper].vars if d.section in ("VAR_INPUT", "VAR_IN_OUT")] if upper in self.functions else STD_PARAMS.get(upper)
        if not order:
            raise CompileError(f"У функции {upper} аргументы передаются по порядку, без имён", line)
        unknown = set(names) - set(order)
        if unknown:
            raise CompileError(f"У функции {upper} нет параметра {sorted(unknown)[0].upper()}", line)
        if upper not in self.functions and set(order) - set(names):
            raise CompileError(f"Не задан параметр функции {upper}", line)

    def fb_members(self, spec, line):
        if spec.name in FB_MEMBERS:
            return FB_MEMBERS[spec.name]
        block = self.blocks.get(spec.name)
        if block is None:
            raise CompileError(f"Неизвестный блок {spec.name}", line)
        return {d.name: d.type for d in block.vars if d.section in ("VAR_INPUT", "VAR_OUTPUT", "VAR_IN_OUT")}

    def member_spec(self, spec, member, line):
        value = self.fb_members(spec, line).get(member)
        if value is None:
            raise CompileError(f"Неизвестный параметр {member}", line)
        return TypeSpec("elem", value) if isinstance(value, str) else value

    def fb_direction(self, spec, member):
        if spec.name in FB_MEMBERS:
            return "VAR_OUTPUT" if member in rt.FB_OUTPUTS[spec.name] else "VAR_INPUT"
        return next(d.section for d in self.blocks[spec.name].vars if d.name == member)

    def member_expr(self, node, scope):
        spec = self.infer(node[1], scope)
        if spec.kind == "struct":
            if node[2] not in spec.fields:
                raise CompileError(f"У структуры нет поля {node[2]}", node[3])
            return None, spec.fields[node[2]]
        if spec.kind != "fb":
            raise CompileError("Обращение через точку возможно только к структуре или блоку", node[3])
        return None, self.member_spec(spec, node[2], node[3])

    def lvalue(self, node, scope):
        root = node
        while root[0] in ("member", "index"):
            root = root[1]
        if root[0] != "var":
            raise CompileError("Слева от «:=» должна быть переменная", self.current_line)
        symbol = scope.get(root[1])
        if symbol and symbol.constant:
            raise CompileError(f"Константу {root[1]} нельзя изменять", root[2], root[3])
        spec = self.infer(node, scope)
        if spec.kind == "fb":
            raise CompileError("Экземпляру блока нельзя присвоить значение", self.current_line)
        return None, spec

    def check_type(self, spec, line, active=None):
        active = set() if active is None else active
        if id(spec) in active:
            raise CompileError("Рекурсивный тип не поддерживается", line)
        active.add(id(spec))
        try:
            if spec.kind == "array":
                if spec.elem.kind == "fb":
                    raise CompileError("Массивы функциональных блоков не поддерживаются", line)
                size = (spec.high - spec.low + 1) * self.check_type(spec.elem, line, active)
            elif spec.kind == "struct":
                size = sum(self.check_type(t, line, active) for t in spec.fields.values())
            else:
                size = 1
                if spec.kind == "fb" and spec.name not in FB_MEMBERS and spec.name not in self.blocks:
                    raise CompileError(f"Неизвестный тип {spec.name}", line)
            if size > 50_000:
                raise CompileError("Тип содержит больше 50000 элементов", line)
            return size
        finally:
            active.remove(id(spec))

    def unit(self, pou):
        self.current_unit = pou.name.upper()
        scope = {}
        for decl in pou.vars:
            if decl.name in scope:
                raise CompileError(f"Переменная {decl.name} объявлена дважды", decl.line)
            self.check_type(decl.type, decl.line)
            if decl.type.kind == "fb" and decl.type.name in self.blocks:
                self.dependencies[self.current_unit].add(decl.type.name)
            if decl.address:
                if pou.kind == "FUNCTION" or decl.constant or decl.type.kind != "elem":
                    raise CompileError("AT требует изменяемую элементарную переменную PROGRAM или FUNCTION_BLOCK", decl.line)
                try:
                    rt.address_parts(decl.address, decl.type.name)
                except rt.IecError as exc:
                    raise CompileError(str(exc), decl.line) from None
            scope[decl.name] = Symbol(decl.type, decl.constant)
        if pou.kind == "FUNCTION":
            if pou.name.lower() in scope:
                raise CompileError("Имя переменной совпадает с именем функции", pou.line)
            self.check_type(pou.return_type, pou.line)
            scope[pou.name.lower()] = Symbol(pou.return_type)
        for decl in pou.vars:
            self.initial(decl.type, decl.init, scope, decl.line)
        self.statements(pou.body, scope, 0, pou)

    def check_il(self, block, scope):
        """Анализ аккумулятора на графе переходов, включая отложенные операции."""
        from .il_compiler import ARITH, COMPARE, LOGIC

        _, instructions, labels, _ = block
        # Resolve names even in unreachable instructions: check and run must
        # accept the same program independently of backend traversal.
        for op, _, _, _, operand, line in instructions:
            if op == "CAL":
                call = operand if operand[0] == "call" else ("call", operand[1], [], line, [])
                self.call_statement(call, scope, 0, line)
            elif op == "JMP":
                if operand not in labels:
                    raise CompileError(f"Нет метки {operand}", line)
            elif operand is not None:
                self.infer(operand, scope)
                if op in ("ST", "S", "R"):
                    self.lvalue(operand, scope)
        depths, depth = [], 0
        for op, _, _, deferred, _, line in instructions:
            depths.append(depth)
            if deferred:
                depth += 1
            elif op == ")":
                depth -= 1
                if depth < 0:
                    raise CompileError("Лишняя закрывающая скобка IL", line)
        depths.append(depth)
        if depth:
            raise CompileError("Не закрыта отложенная операция IL", instructions[-1][-1])

        def combine(op, left, right, line):
            if left is None or right is None:
                raise CompileError("Аккумулятор IL не инициализирован: нужен LD", line)
            self.require(left, right, line)
            allowed = set(rt.INT_RANGES) | {"BOOL"} if op in LOGIC else NUMERIC | {"TIME"}
            if op in COMPARE:
                return TypeSpec("elem", "BOOL")
            if left.name not in allowed or right.name not in allowed or op == "MOD" and (left.name not in rt.INT_RANGES or right.name not in rt.INT_RANGES):
                raise CompileError(f"Недопустимые типы оператора IL {op}", line)
            return TypeSpec("elem", "LREAL") if left.name in ("REAL", "LREAL") or right.name in ("REAL", "LREAL") else left

        states, pending = {0: (None, ())}, [0]
        while pending:
            pc = pending.pop()
            if pc >= len(instructions):
                continue
            accumulator, stack = states[pc]
            op, negate, cond, deferred, operand, line = instructions[pc]
            if cond and (accumulator is None or accumulator.name != "BOOL"):
                raise CompileError("Условный переход IL требует BOOL в аккумуляторе", line)
            value = self.infer(operand, scope) if operand is not None and op not in ("JMP", "CAL") else None
            if negate and value and value.name not in set(rt.INT_RANGES) | {"BOOL"}:
                raise CompileError("Отрицание IL требует BOOL или целое", line)
            if deferred:
                if accumulator is None:
                    raise CompileError("Отложенная операция требует LD", line)
                stack = (*stack, (op, accumulator))
                accumulator = value or accumulator
            elif op == ")":
                saved_op, saved = stack[-1]
                stack = stack[:-1]
                accumulator = combine(saved_op, saved, accumulator, line)
            elif op == "LD":
                accumulator = value
            elif op == "ST":
                self.require(self.lvalue(operand, scope)[1], accumulator, line)
            elif op in ("S", "R"):
                self.require(TypeSpec("elem", "BOOL"), accumulator, line)
                self.require(TypeSpec("elem", "BOOL"), self.lvalue(operand, scope)[1], line)
            elif op == "NOT":
                if accumulator is None or accumulator.name not in set(rt.INT_RANGES) | {"BOOL"}:
                    raise CompileError("NOT требует BOOL или целое в аккумуляторе", line)
            elif op in ARITH | LOGIC | set(COMPARE):
                accumulator = combine(op, accumulator, value, line)
            successors = [pc + 1]
            if op == "JMP":
                if operand not in labels:
                    raise CompileError(f"Нет метки {operand}", line)
                target = labels[operand]
                if depths[target] != depths[pc]:
                    raise CompileError("JMP не может входить или выходить из отложенной операции", line)
                successors = [target, pc + 1] if cond else [target]
            elif op == "RET" and not cond:
                successors = []
            for target in successors:
                state = (accumulator, stack)
                if target not in states:
                    states[target] = state
                    pending.append(target)
                elif states[target] != state:
                    previous, previous_stack = states[target]
                    if target >= len(instructions) or instructions[target][0] == "LD" and not instructions[target][3]:
                        if previous_stack != stack:
                            raise CompileError("Несовместимый стек отложенных операций IL", line)
                        continue
                    if previous_stack != stack or previous is None or accumulator is None:
                        raise CompileError("Неопределённое состояние аккумулятора IL после перехода", line)
                    self.require(previous, accumulator, line)
                    merged = TypeSpec("elem", "LREAL") if previous.name in ("REAL", "LREAL") or accumulator.name in ("REAL", "LREAL") else previous
                    if merged != previous:
                        states[target] = (merged, stack)
                        pending.append(target)


def analyze(units):
    analyzer = Analyzer(units)
    for pou in units:
        first_error = len(analyzer.errors)
        try:
            analyzer.cache.clear()
            analyzer.unit(pou)
        except CompileError as exc:
            analyzer.errors.append(exc)
        if getattr(pou, "element_id", ""):
            for error in analyzer.errors[first_error:]:
                error.where, error.element_id = pou.origin, pou.element_id
    if analyzer.errors:
        raise SemanticErrors(analyzer.errors[:50])
    active, done = set(), set()
    def visit(name):
        if name in active:
            unit = next(u for u in units if u.name.upper() == name)
            error = CompileError(f"Рекурсивный вызов или экземпляр POU {name} не поддерживается", unit.line)
            if getattr(unit, "element_id", ""):
                error.where, error.element_id = unit.origin, unit.element_id
            raise error
        if name in done:
            return
        active.add(name)
        for child in analyzer.dependencies[name]:
            visit(child)
        active.remove(name)
        done.add(name)
    for name in analyzer.dependencies:
        visit(name)
