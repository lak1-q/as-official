"""Instruction List (МЭК 61131-3): разбор тела программы и генерация Python.

Описания переменных разбирает парсер ST, тело — построчно: «[метка:] оператор[N|C|CN][(] [операнд]».
Поддерживаются LD, ST, S, R, AND, OR, XOR, NOT, ADD, SUB, MUL, DIV, MOD, GT, GE, EQ, NE, LE, LT,
JMP, CAL, RET (с модификаторами N, C, CN), отложенные операции «AND( … )» и вызов блоков CAL T1(IN := x).
Тело превращается в автомат: счётчик команд _pc и аккумулятор _cr (текущий результат).
"""
from .st_compiler import CompileError, Parser, Token

LOGIC = {"AND", "OR", "XOR"}
ARITH = {"ADD", "SUB", "MUL", "DIV", "MOD"}
COMPARE = {"GT": ">", "GE": ">=", "EQ": "==", "NE": "!=", "LE": "<=", "LT": "<"}
DEFERRABLE = LOGIC | ARITH | set(COMPARE)
BASE_OPS = {"LD", "ST", "S", "R", "NOT", "JMP", "CAL", "RET"} | DEFERRABLE


def _split(word: str) -> tuple[str, bool, str]:
    """«ANDN» → (AND, отрицание, ""), «JMPCN» → (JMP, False, "CN")."""
    for base in ("JMP", "CAL", "RET"):
        if word.startswith(base) and word[len(base):] in ("", "C", "CN"):
            return base, False, word[len(base):]
    if word in BASE_OPS:
        return word, False, ""
    if word.endswith("N") and word[:-1] in (LOGIC | {"LD", "ST"}):
        return word[:-1], True, ""
    raise ValueError(word)


def parse_il_body(parser: Parser, end: str) -> list:
    instructions, labels = [], {}
    tokens = parser.tokens
    while not parser.is_kw(end):
        if parser.tok.kind == "eof":
            raise parser.error(f"Не хватает {end}")
        line = parser.tok.line
        start = parser.pos
        while not (parser.tok.kind == "eof" or parser.is_kw(end) or parser.tok.line != line):
            parser.next()
        part = tokens[start:parser.pos]
        if part and part[0].kind == "id" and len(part) > 1 and part[1].kind == "op" and part[1].value == ":":
            label = part[0].value.upper()
            if label in labels:
                raise CompileError(f"Метка {label} объявлена дважды", line, part[0].col)
            labels[label] = len(instructions)
            part = part[2:]
        if part:
            instructions.append(_parse_instruction(part, line))
    return [("il_block", instructions, labels, tokens[0].line)]


def _parse_instruction(part: list[Token], line: int):
    head = part[0]
    if head.kind == "op" and head.value == ")":
        if len(part) > 1:
            raise CompileError("После «)» ничего не должно быть", line, part[1].col)
        return (")", False, "", False, None, line)
    if head.kind not in ("id", "kw"):
        raise CompileError(f"Ожидался оператор IL (LD, ST, AND…), а встретилось «{head.text}»", line, head.col)
    try:
        op, negate, cond = _split(str(head.value).upper())
    except ValueError:
        raise CompileError(f"Неизвестный оператор IL «{head.text}»", line, head.col) from None
    rest = part[1:]
    deferred = False
    if rest and rest[0].kind == "op" and rest[0].value == "(":
        if op not in DEFERRABLE:
            raise CompileError(f"Оператор {op} нельзя откладывать скобкой", line, rest[0].col)
        deferred, rest = True, rest[1:]
    operand = None
    if rest:
        if op == "JMP":
            if len(rest) != 1 or rest[0].kind != "id":
                raise CompileError("После JMP указывается метка", line, rest[0].col)
            operand = rest[0].value.upper()
        else:
            sub = Parser(rest + [Token("eof", None, line, rest[-1].col + 1, "конец строки")])
            operand = sub.parse_postfix() if op == "CAL" else sub.parse_expression()
            if sub.tok.kind != "eof":
                raise CompileError(f"Лишнее в строке: «{sub.tok.text}»", line, sub.tok.col)
    needs_operand = op not in ("NOT", "RET") and not deferred
    if needs_operand and operand is None:
        raise CompileError(f"У оператора {head.text} нужен операнд", line, head.col)
    if op in ("NOT", "RET") and operand is not None:
        raise CompileError(f"У оператора {op} нет операнда", line, head.col)
    return (op, negate, cond, deferred, operand, line)


def _apply(op: str, a: str, b: str) -> str:
    if op in LOGIC:
        return f"rt.{op.lower()}_({a}, {b})" if op != "XOR" else f"rt.xor({a}, {b})"
    if op in ("DIV", "MOD"):
        return f"rt.{op.lower()}({a}, {b})"
    if op in ARITH:
        return f"({a} {dict(ADD='+', SUB='-', MUL='*')[op]} {b})"
    return f"({a} {COMPARE[op]} {b})"


def generate_il(gen, block, scope: dict, indent: int) -> None:
    _, instructions, labels, _ = block
    emit = gen.emit
    emit("_pc, _cr, _stack = 0, None, []", indent)
    emit("while True:", indent)
    body = indent + 1
    for index, (op, negate, cond, deferred, operand, line) in enumerate(instructions):
        emit(f"if _pc == {index}:", body, line)
        inner = body + 1
        emit("rt.tick()", inner, line)
        guard = {"": None, "C": "_cr", "CN": "not _cr"}[cond]
        if guard:
            emit(f"if {guard}:", inner, line)
            inner += 1
        value = gen.expr(operand, scope) if operand is not None and op not in ("JMP", "CAL") else None
        if value is not None and negate:
            value = f"rt.not_({value})"
        if op == ")":
            emit("if not _stack: raise rt.IecError('Лишняя закрывающая скобка')", inner, line)
            emit("_op, _neg, _saved = _stack.pop()", inner, line)
            emit("_v = rt.not_(_cr) if _neg else _cr", inner, line)
            for i, name in enumerate(sorted(DEFERRABLE)):
                emit(f"{'if' if i == 0 else 'elif'} _op == {name!r}: _cr = {_apply(name, '_saved', '_v')}", inner, line)
        elif deferred:
            emit(f"_stack.append(({op!r}, {negate}, _cr))", inner, line)
            if value is not None:
                emit(f"_cr = {gen.expr(operand, scope)}", inner, line)
        elif op == "LD":
            emit(f"_cr = {value}", inner, line)
        elif op == "ST":
            target, spec = gen.lvalue(operand, scope)
            emit(f"{target} = {gen.wrapped('rt.not_(_cr)' if negate else '_cr', spec)}", inner, line)
        elif op in ("S", "R"):
            target, spec = gen.lvalue(operand, scope)
            emit(f"if _cr: {target} = {op == 'S'}", inner, line)
        elif op == "NOT":
            emit("_cr = rt.not_(_cr)", inner, line)
        elif op in DEFERRABLE:
            emit(f"_cr = {_apply(op, '_cr', value)}", inner, line)
        elif op == "JMP":
            if operand not in labels:
                raise CompileError(f"Нет метки {operand}", line)
            emit(f"_pc = {labels[operand]}", inner, line)
            emit("continue", inner, line)
        elif op == "CAL":
            call = operand if operand[0] == "call" else ("call", operand[1], [], line, [])
            gen.call_statement(call, scope, inner, line)
        elif op == "RET":
            emit("return", inner, line)
        emit(f"_pc = {index + 1}", body + 1, line)
    emit("break", body)
