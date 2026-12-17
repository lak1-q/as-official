"""Разбор Structured Text в общую IEC IR и совместимый вход compile_st.

Поддерживается: PROGRAM, FUNCTION, FUNCTION_BLOCK; секции VAR, VAR_INPUT, VAR_OUTPUT, VAR_TEMP, VAR CONSTANT
(адреса AT %… привязаны к виртуальному образу памяти); TYPE, STRUCT, перечисления, STRING, массивы, экземпляры
стандартных (TON, CTU…) и пользовательских блоков; операторы :=, IF, CASE, FOR, WHILE, REPEAT, EXIT,
CONTINUE, RETURN, вызовы функций и блоков; литералы чисел (16#FF, 2#1010, 1_000), REAL, TIME (T#1s500ms),
строк, TRUE/FALSE. Идентификаторы, как в МЭК, нечувствительны к регистру.

Проверка и генерация вынесены в semantic.py и python_backend.py. compile_st
сохраняет прежний интерфейс компиляции в Python для существующих клиентов.
"""
import re
import math
from dataclasses import dataclass

from . import runtime as rt
from .ast import Expression, SourceSpan

SOURCE_LIMIT = 30_000
TOKEN_LIMIT = 12_000
NESTING_LIMIT = 80


from .diagnostics import CompileError


# ================================================================ лексер

KEYWORDS = {
    "PROGRAM", "END_PROGRAM", "FUNCTION", "END_FUNCTION", "FUNCTION_BLOCK", "END_FUNCTION_BLOCK",
    "VAR", "VAR_INPUT", "VAR_OUTPUT", "VAR_IN_OUT", "VAR_TEMP", "VAR_GLOBAL", "VAR_EXTERNAL", "END_VAR",
    "CONSTANT", "RETAIN", "NON_RETAIN", "AT",
    "IF", "THEN", "ELSIF", "ELSE", "END_IF", "CASE", "OF", "END_CASE", "FOR", "TO", "BY", "DO", "END_FOR",
    "WHILE", "END_WHILE", "REPEAT", "UNTIL", "END_REPEAT", "EXIT", "CONTINUE", "RETURN",
    "TRUE", "FALSE", "AND", "OR", "XOR", "NOT", "MOD", "ARRAY",
    "TYPE", "END_TYPE", "STRUCT", "END_STRUCT",
}
OPERATORS = [":=", "=>", "<>", "<=", ">=", "**", "..", "(", ")", "[", "]", ",", ";", ":", ".", "+", "-", "*", "/",
             "=", "<", ">", "&", "#"]
TIME_UNITS = {"D": 86_400_000, "H": 3_600_000, "M": 60_000, "S": 1000, "MS": 1}
TIME_RE = re.compile(r"(?i)(\d+(?:\.\d+)?)(ms|d|h|m|s)")


@dataclass
class Token:
    kind: str  # id, kw, int, real, time, str, op, addr, eof
    value: object
    line: int
    col: int
    text: str = ""
    type_name: str = ""


def parse_time(body: str, line: int, col: int) -> int:
    text = body.replace("_", "")
    negative = text.startswith("-")
    text = text.lstrip("+-")
    pos, total = 0, 0.0
    for m in TIME_RE.finditer(text):
        if m.start() != pos:
            break
        total += float(m.group(1)) * TIME_UNITS[m.group(2).upper()]
        pos = m.end()
    if pos != len(text) or not text:
        raise CompileError(f"Неверный литерал времени: T#{body}", line, col)
    if not math.isfinite(total):
        raise CompileError("Слишком большой литерал времени", line, col)
    return int(-total if negative else total)


def tokenize(source: str) -> list[Token]:
    if len(source) > SOURCE_LIMIT:
        raise CompileError(f"Программа длиннее {SOURCE_LIMIT} символов")
    tokens, i, line, col = [], 0, 1, 1
    n = len(source)

    def advance(count: int) -> None:
        nonlocal i, line, col
        for ch in source[i:i + count]:
            if ch == "\n":
                line, col = line + 1, 1
            else:
                col += 1
        i += count

    while i < n:
        ch = source[i]
        if ch in " \t\r\n":
            advance(1)
            continue
        if source.startswith("(*", i):
            end = source.find("*)", i + 2)
            if end < 0:
                raise CompileError("Комментарий (* не закрыт *)", line, col)
            advance(end + 2 - i)
            continue
        if source.startswith("//", i):
            end = source.find("\n", i)
            advance((end if end >= 0 else n) - i)
            continue
        start_line, start_col = line, col
        if ch == "'":
            end = i + 1
            while end < n and source[end] != "'":
                if source[end] == "$":
                    end += 1
                end += 1
            if end >= n:
                raise CompileError("Строка не закрыта кавычкой '", line, col)
            raw = source[i + 1:end]
            value = re.sub(r"\$(.)", lambda m: {"N": "\n", "n": "\n", "T": "\t", "t": "\t", "'": "'", "$": "$"}.get(m.group(1), m.group(1)), raw)
            tokens.append(Token("str", value, start_line, start_col, source[i:end + 1]))
            advance(end + 1 - i)
            continue
        if ch == "%":
            m = re.match(r"%[IQM][XBWDL]?\d+(\.\d+)*", source[i:], re.I)
            if not m:
                raise CompileError("Неверный адрес (ожидается вида %IX0.0)", line, col)
            tokens.append(Token("addr", m.group(0), start_line, start_col, m.group(0)))
            advance(m.end())
            continue
        if ch.isascii() and ch.isalpha() or ch == "_":
            m = re.match(r"[A-Za-z_][A-Za-z0-9_]*", source[i:])
            word = m.group(0)
            upper = word.upper()
            # Типизированные литералы: T#5s, TIME#5s, INT#5, 16#FF…
            if source.startswith("#", i + len(word)):
                rest = source[i + len(word) + 1:]
                if upper in ("T", "TIME", "LT", "LTIME"):
                    tm = re.match(r"[-+]?[0-9A-Za-z_.]+", rest)
                    if not tm:
                        raise CompileError("Неверный литерал времени", line, col)
                    value = parse_time(tm.group(0), line, col)
                    text = source[i:i + len(word) + 1 + tm.end()]
                    tokens.append(Token("time", value, start_line, start_col, text))
                    advance(len(text))
                    continue
                if upper == "BOOL":
                    bm = re.match(r"(?i)(TRUE|FALSE|1|0)", rest)
                    if bm:
                        text = source[i:i + len(word) + 1 + bm.end()]
                        tokens.append(Token("kw", "TRUE" if bm.group(0).upper() in ("TRUE", "1") else "FALSE", start_line, start_col, text))
                        advance(len(text))
                        continue
                if upper not in ELEMENTARY:
                    raise CompileError(f"Неизвестный тип литерала {upper}", line, col)
                literal = re.match(r"[-+]?(?:(?:2|8|16)#[0-9A-Fa-f_]+|\d[\d_]*(?:\.\d[\d_]*)?(?:[eE][+-]?\d+)?)", rest)
                if not literal:
                    raise CompileError(f"Неверный литерал {upper}", line, col)
                inner = tokenize(literal.group(0))
                node = Parser(inner).parse_expression()
                if node[0] != "lit" or node[2] not in ("int", "real"):
                    raise CompileError(f"Неверный литерал {upper}", line, col)
                value = node[1]
                if upper in rt.INT_RANGES and (not isinstance(value, int) or not rt.INT_RANGES[upper][0] <= value <= rt.INT_RANGES[upper][1]):
                    raise CompileError(f"Литерал вне диапазона {upper}", line, col)
                if upper not in rt.INT_RANGES and upper not in ("REAL", "LREAL"):
                    raise CompileError(f"Неверный литерал {upper}", line, col)
                if upper in ("REAL", "LREAL"):
                    value = float(value)
                    if not math.isfinite(value):
                        raise CompileError("Слишком большой вещественный литерал", line, col)
                text = source[i:i + len(word) + 1 + literal.end()]
                tokens.append(Token("real" if upper in ("REAL", "LREAL") else "int", value, line, col, text, upper))
                advance(len(text))
                continue
            if upper in KEYWORDS:
                tokens.append(Token("kw", upper, start_line, start_col, word))
            else:
                tokens.append(Token("id", word, start_line, start_col, word))
            advance(len(word))
            continue
        if ch.isdigit():
            m = re.match(r"(2|8|16)#([0-9A-Fa-f_]+)", source[i:])
            if m:
                try:
                    value = int(m.group(2).replace("_", ""), int(m.group(1)))
                except ValueError:
                    raise CompileError("Неверные цифры в литерале с основанием", line, col) from None
                tokens.append(Token("int", value, start_line, start_col, m.group(0)))
                advance(m.end())
                continue
            m = re.match(r"\d[\d_]*(\.\d[\d_]*)?([eE][+-]?\d+)?", source[i:])
            text = m.group(0)
            # «1..5» — диапазон, а не дробное число
            if m.group(1) and source.startswith("..", i + len(text.split(".")[0])):
                text = text.split(".")[0]
                tokens.append(Token("int", int(text.replace("_", "")), start_line, start_col, text))
                advance(len(text))
                continue
            clean = text.replace("_", "")
            if m.group(1) or m.group(2):
                value = float(clean)
                if not math.isfinite(value):
                    raise CompileError("Слишком большой вещественный литерал", line, col)
                tokens.append(Token("real", value, start_line, start_col, text))
            else:
                tokens.append(Token("int", int(clean), start_line, start_col, text))
            advance(len(text))
            continue
        for op in OPERATORS:
            if source.startswith(op, i):
                tokens.append(Token("op", op, start_line, start_col, op))
                advance(len(op))
                break
        else:
            raise CompileError(f"Непонятный символ {ch!r}", line, col)
    if len(tokens) > TOKEN_LIMIT:
        raise CompileError("Слишком много токенов в программе", line, col)
    depth = 0
    for token in tokens:
        if token.value in ("(", "[", "IF", "FOR", "WHILE", "REPEAT", "CASE"):
            depth += 1
            if depth > NESTING_LIMIT:
                raise CompileError("Слишком глубокая вложенность программы", token.line, token.col)
        elif token.value in (")", "]", "END_IF", "END_FOR", "END_WHILE", "END_REPEAT", "END_CASE"):
            depth = max(0, depth - 1)
    tokens.append(Token("eof", None, line, col, "конец программы"))
    return tokens


# ================================================================ дерево разбора

from .model import ELEMENTARY, TypeSpec, VarDecl, Pou


class Parser:
    def __init__(self, tokens: list[Token]):
        self.tokens, self.pos = tokens, 0
        self.types: dict[str, TypeSpec] = {}
        self.enum_literals: dict[str, tuple] = {}
        self.node_count = 0

    def expression(self, kind, *operands, start=None):
        self.node_count += 1
        if self.node_count > 10_000:
            raise self.error("Дерево программы содержит больше 10000 узлов")
        if start is None:
            start = next((value for value in operands if isinstance(value, Expression)), self.tokens[max(0, self.pos - 1)])
        line, col = (start.span.line, start.span.col) if isinstance(start, Expression) else (start.line, start.col)
        end = self.tokens[max(0, self.pos - 1)]
        parts = end.text.split("\n")
        end_line = end.line + len(parts) - 1
        end_col = end.col + len(end.text) if len(parts) == 1 else len(parts[-1]) + 1
        return Expression(kind, operands, SourceSpan(line, col, end_line, end_col))

    # ---------------------------------------------------------------- служебное
    @property
    def tok(self) -> Token:
        return self.tokens[self.pos]

    def peek(self, offset: int = 1) -> Token:
        return self.tokens[min(self.pos + offset, len(self.tokens) - 1)]

    def next(self) -> Token:
        token = self.tok
        self.pos += 1
        return token

    def is_kw(self, *words: str) -> bool:
        return self.tok.kind == "kw" and self.tok.value in words

    def is_op(self, *ops: str) -> bool:
        return self.tok.kind == "op" and self.tok.value in ops

    def error(self, message: str, token: Token | None = None) -> CompileError:
        token = token or self.tok
        return CompileError(message, token.line, token.col)

    def expect_kw(self, word: str) -> Token:
        if not self.is_kw(word):
            raise self.error(f"Ожидалось {word}, а встретилось «{self.tok.text}»")
        return self.next()

    def expect_op(self, op: str) -> Token:
        if not self.is_op(op):
            raise self.error(f"Ожидалось «{op}», а встретилось «{self.tok.text}»")
        return self.next()

    def expect_id(self, what: str = "имя") -> Token:
        if self.tok.kind != "id":
            raise self.error(f"Ожидалось {what}, а встретилось «{self.tok.text}»")
        return self.next()

    def skip_semicolons(self) -> None:
        while self.is_op(";"):
            self.next()

    # ---------------------------------------------------------------- программные единицы
    def parse_units(self, il: bool = False) -> list[Pou]:
        units = []
        while self.tok.kind != "eof":
            if self.is_kw("TYPE"):
                self.parse_types()
            elif self.is_kw("PROGRAM", "FUNCTION", "FUNCTION_BLOCK"):
                units.append(self.parse_pou(il))
            else:
                raise self.error("Ожидалось PROGRAM, FUNCTION или FUNCTION_BLOCK")
        if not any(u.kind == "PROGRAM" for u in units):
            raise CompileError("Нет программы: нужен блок PROGRAM … END_PROGRAM", 1, 1)
        return units

    def parse_types(self):
        self.next()
        while not self.is_kw("END_TYPE"):
            token = self.expect_id("имя типа")
            name = token.value.upper()
            if name in self.types or name in ELEMENTARY:
                raise self.error(f"Тип {name} объявлен дважды", token)
            self.expect_op(":")
            if self.is_op("("):
                self.next()
                entries, value = [], 0
                while True:
                    item = self.expect_id("элемент перечисления")
                    if self.is_op(":="):
                        self.next()
                        value = self.parse_const_int()
                    if item.value.lower() in self.enum_literals or any(t.value.lower() == item.value.lower() for t, _ in entries):
                        raise self.error("Имена элементов перечислений должны быть уникальны", item)
                    entries.append((item, value))
                    value += 1
                    if not self.is_op(","):
                        break
                    self.next()
                self.expect_op(")")
                spec = TypeSpec("enum", name, values=tuple(v for _, v in entries))
                self.enum_literals.update({t.value.lower(): ("lit", v, spec) for t, v in entries})
            else:
                spec = self.parse_type()
                if spec.kind == "struct":
                    spec.name = name
            self.types[name] = spec
            self.expect_op(";")
        self.next()

    def parse_pou(self, il: bool) -> Pou:
        start = self.next()
        kind = start.value
        name = self.expect_id("имя программы").value
        pou = Pou(kind, name, start.line)
        if kind == "FUNCTION":
            self.expect_op(":")
            pou.return_type = self.parse_type()
        while self.is_kw("VAR", "VAR_INPUT", "VAR_OUTPUT", "VAR_IN_OUT", "VAR_TEMP", "VAR_GLOBAL", "VAR_EXTERNAL"):
            pou.vars.extend(self.parse_var_section())
        end = "END_" + kind
        if il and kind == "PROGRAM":
            from .il_compiler import parse_il_body

            pou.body = parse_il_body(self, end)
        else:
            pou.body = self.parse_statements(end)
        self.expect_kw(end)
        return pou

    def parse_var_section(self) -> list[VarDecl]:
        section = self.next().value
        constant = False
        while self.is_kw("CONSTANT", "RETAIN", "NON_RETAIN"):
            constant = constant or self.tok.value == "CONSTANT"
            self.next()
        decls = []
        while not self.is_kw("END_VAR"):
            names = [self.expect_id("имя переменной")]
            while self.is_op(","):
                self.next()
                names.append(self.expect_id("имя переменной"))
            address = ""
            if self.is_kw("AT"):
                self.next()
                if self.tok.kind != "addr":
                    raise self.error("После AT ожидается адрес, например %IX0.0")
                address = self.next().value.upper()
            self.expect_op(":")
            type_spec = self.parse_type()
            init = None
            if self.is_op(":="):
                self.next()
                init = self.parse_initializer()
            self.expect_op(";")
            decls.extend(VarDecl(t.value.lower(), type_spec, init, section, t.line, t.value, constant, address) for t in names)
        self.expect_kw("END_VAR")
        return decls

    def parse_initializer(self):
        if self.is_op("["):
            self.next()
            items = [self.parse_expression()]
            while self.is_op(","):
                self.next()
                items.append(self.parse_expression())
            self.expect_op("]")
            return ("list", items)
        return self.parse_expression()

    def parse_type(self) -> TypeSpec:
        if self.is_kw("STRUCT"):
            self.next()
            fields = {}
            while not self.is_kw("END_STRUCT"):
                names = [self.expect_id("имя поля")]
                while self.is_op(","):
                    self.next()
                    names.append(self.expect_id("имя поля"))
                self.expect_op(":")
                spec = self.parse_type()
                self.expect_op(";")
                for token in names:
                    if token.value.lower() in fields:
                        raise self.error("Поле объявлено дважды", token)
                    fields[token.value.lower()] = spec
            self.next()
            return TypeSpec("struct", "STRUCT", fields=fields)
        if self.is_kw("ARRAY"):
            self.next()
            self.expect_op("[")
            bounds = []
            while True:
                low = self.parse_const_int()
                self.expect_op("..")
                high = self.parse_const_int()
                if high < low or high - low > 10_000:
                    raise self.error("Неверные границы массива")
                bounds.append((low, high))
                if not self.is_op(","):
                    break
                self.next()
            self.expect_op("]")
            self.expect_kw("OF")
            elem = self.parse_type()
            for low, high in reversed(bounds):
                elem = TypeSpec("array", low=low, high=high, elem=elem)
            return elem
        token = self.expect_id("тип")
        name = token.value.upper()
        if name in self.types:
            return self.types[name]
        length = None
        if name == "STRING" and self.is_op("["):
            self.next()
            length = self.parse_const_int()
            if not 0 <= length <= 10_000:
                raise self.error("Длина STRING должна быть от 0 до 10000")
            self.expect_op("]")
        if name in ELEMENTARY:
            return TypeSpec("elem", name, length=length)
        return TypeSpec("fb", name)  # стандартный или пользовательский блок — проверим при генерации

    def parse_const_int(self) -> int:
        sign = 1
        if self.is_op("-"):
            self.next()
            sign = -1
        if self.tok.kind != "int":
            raise self.error("Ожидалось целое число")
        return sign * self.next().value

    # ---------------------------------------------------------------- операторы
    def parse_statements(self, *terminators: str) -> list:
        stmts = []
        while not self.is_kw(*terminators):
            if self.tok.kind == "eof":
                raise self.error(f"Не хватает {terminators[-1]}")
            if self.tok.kind == "kw" and str(self.tok.value).startswith("END_"):
                raise self.error(f"Не хватает {terminators[-1]} перед {self.tok.value}")
            if self.is_op(";"):
                self.next()
                continue
            stmts.append(self.parse_statement())
        return stmts

    def parse_statement(self):
        token = self.tok
        line = token.line
        if self.is_kw("IF"):
            self.next()
            branches = []
            cond = self.parse_expression()
            self.expect_kw("THEN")
            branches.append((cond, self.parse_statements("ELSIF", "ELSE", "END_IF")))
            else_body = []
            while self.is_kw("ELSIF"):
                self.next()
                cond = self.parse_expression()
                self.expect_kw("THEN")
                branches.append((cond, self.parse_statements("ELSIF", "ELSE", "END_IF")))
            if self.is_kw("ELSE"):
                self.next()
                else_body = self.parse_statements("END_IF")
            self.expect_kw("END_IF")
            self.skip_semicolons()
            return ("if", branches, else_body, line)
        if self.is_kw("CASE"):
            self.next()
            selector = self.parse_expression()
            self.expect_kw("OF")
            cases, else_body = [], []
            while not self.is_kw("ELSE", "END_CASE"):
                labels = [self.parse_case_label()]
                while self.is_op(","):
                    self.next()
                    labels.append(self.parse_case_label())
                self.expect_op(":")
                body = []
                while not self.is_kw("ELSE", "END_CASE") and not self.at_case_label():
                    if self.is_op(";"):
                        self.next()
                        continue
                    body.append(self.parse_statement())
                cases.append((labels, body))
            if self.is_kw("ELSE"):
                self.next()
                else_body = self.parse_statements("END_CASE")
            self.expect_kw("END_CASE")
            self.skip_semicolons()
            return ("case", selector, cases, else_body, line)
        if self.is_kw("FOR"):
            self.next()
            var = self.expect_id("переменная цикла")
            self.expect_op(":=")
            start = self.parse_expression()
            self.expect_kw("TO")
            end = self.parse_expression()
            step = None
            if self.is_kw("BY"):
                self.next()
                step = self.parse_expression()
            self.expect_kw("DO")
            body = self.parse_statements("END_FOR")
            self.expect_kw("END_FOR")
            self.skip_semicolons()
            return ("for", ("var", var.value.lower(), var.line, var.col), start, end, step, body, line)
        if self.is_kw("WHILE"):
            self.next()
            cond = self.parse_expression()
            self.expect_kw("DO")
            body = self.parse_statements("END_WHILE")
            self.expect_kw("END_WHILE")
            self.skip_semicolons()
            return ("while", cond, body, line)
        if self.is_kw("REPEAT"):
            self.next()
            body = self.parse_statements("UNTIL")
            self.expect_kw("UNTIL")
            cond = self.parse_expression()
            self.expect_kw("END_REPEAT")
            self.skip_semicolons()
            return ("repeat", body, cond, line)
        for word, kind in (("EXIT", "exit"), ("CONTINUE", "continue"), ("RETURN", "return")):
            if self.is_kw(word):
                self.next()
                self.expect_op(";")
                return (kind, line)
        if token.kind != "id":
            raise self.error(f"Ожидался оператор, а встретилось «{token.text}»")
        target = self.parse_postfix()
        if self.is_op(":="):
            self.next()
            value = self.parse_expression()
            self.expect_op(";")
            return ("assign", target, value, line)
        if target[0] == "call":
            self.expect_op(";")
            return ("callstmt", target, line)
        raise self.error("Ожидалось присваивание «:=» или вызов")

    def parse_case_label(self):
        low = self.parse_expression()
        if self.is_op(".."):
            self.next()
            return ("range", low, self.parse_expression())
        return ("value", low)

    def at_case_label(self) -> bool:
        """Начинается ли здесь новая метка CASE: «число:», «число..число:», «a, b:» или «ИМЯ:»."""
        i = self.pos
        toks = self.tokens
        if toks[i].kind == "op" and toks[i].value == "-":
            i += 1
        if toks[i].kind not in ("int", "id"):
            return False
        j = i + 1
        while toks[j].kind == "op" and toks[j].value in ("..", ","):
            j += 1
            if toks[j].kind == "op" and toks[j].value == "-":
                j += 1
            if toks[j].kind not in ("int", "id"):
                return False
            j += 1
        return toks[j].kind == "op" and toks[j].value == ":"

    # ---------------------------------------------------------------- выражения
    BINARY = [
        ({"OR"}, "kw"), ({"XOR"}, "kw"), ({"AND", "&"}, "any"), ({"=", "<>"}, "op"),
        ({"<", ">", "<=", ">="}, "op"), ({"+", "-"}, "op"), ({"*", "/", "MOD"}, "any"),
    ]

    def parse_expression(self, level: int = 0):
        if level == len(self.BINARY):
            return self.parse_power()
        ops, _ = self.BINARY[level]
        left = self.parse_expression(level + 1)
        while (self.tok.kind in ("op", "kw")) and self.tok.value in ops:
            op = self.next().value
            right = self.parse_expression(level + 1)
            left = self.expression("bin", "AND" if op == "&" else op, left, right)
        return left

    def parse_power(self):
        base = self.parse_unary()
        if self.is_op("**"):
            self.next()
            return self.expression("bin", "**", base, self.parse_power())
        return base

    def parse_unary(self):
        token = self.tok
        if self.is_op("-"):
            self.next()
            operand = self.parse_unary()
            if operand[0] == "lit" and isinstance(operand[2], str) and (operand[2] in ("int", "real", "time") or operand[2] in ELEMENTARY):
                return self.expression("lit", -operand[1], operand[2], start=token)
            return self.expression("un", "-", operand, start=token)
        if self.is_op("+"):
            self.next()
            return self.parse_unary()
        if self.is_kw("NOT"):
            self.next()
            return self.expression("un", "NOT", self.parse_unary(), start=token)
        return self.parse_postfix()

    def parse_postfix(self):
        token = self.tok
        if token.kind == "int":
            self.next()
            return self.expression("lit", token.value, token.type_name or "int", start=token)
        if token.kind == "real":
            self.next()
            return self.expression("lit", token.value, token.type_name or "real", start=token)
        if token.kind == "time":
            self.next()
            return self.expression("lit", token.value, "time", start=token)
        if token.kind == "str":
            self.next()
            return self.expression("lit", token.value, "str", start=token)
        if self.is_kw("TRUE", "FALSE"):
            self.next()
            return self.expression("lit", token.value == "TRUE", "bool", start=token)
        if self.is_op("("):
            self.next()
            inner = self.parse_expression()
            self.expect_op(")")
            return inner
        if token.kind != "id":
            raise self.error(f"Ожидалось значение, а встретилось «{token.text}»")
        self.next()
        if token.value.lower() in self.enum_literals and not self.is_op("("):
            return self.expression(*self.enum_literals[token.value.lower()], start=token)
        node = self.expression("var", token.value.lower(), token.line, token.col, start=token)
        while True:
            if self.is_op("("):
                if node[0] != "var":
                    raise self.error("Вызывать можно только по имени")
                node = self.parse_call_args(node[1], token.line, token)
            elif self.is_op("."):
                self.next()
                member = self.expect_id("имя выхода блока")
                node = self.expression("member", node, member.value.lower(), member.line, start=token)
            elif self.is_op("["):
                self.next()
                idx = [self.parse_expression()]
                while self.is_op(","):
                    self.next()
                    idx.append(self.parse_expression())
                self.expect_op("]")
                node = self.expression("index", node, idx, token.line, start=token)
            else:
                return node

    def parse_call_args(self, name: str, line: int, start=None):
        self.expect_op("(")
        args, outputs = [], []
        while not self.is_op(")"):
            if self.tok.kind == "id" and self.peek().kind == "op" and self.peek().value in (":=", "=>"):
                param = self.next().value.lower()
                arrow = self.next().value
                if arrow == "=>":
                    outputs.append((param, self.parse_postfix()))
                else:
                    args.append((param, self.parse_expression()))
            else:
                args.append((None, self.parse_expression()))
            if not self.is_op(")"):
                self.expect_op(",")
        self.expect_op(")")
        return self.expression("call", name, args, line, outputs, start=start)


# ================================================================ генерация Python

from .library import STD_FUNCTIONS, STD_PARAMS, FB_MEMBERS, CONVERSION
from .python_backend import Generator, Compiled


def compile_st(source: str, il: bool = False) -> Compiled:
    try:
        return _compile_st(source, il)
    except RecursionError:
        raise CompileError("Слишком глубокая вложенность программы") from None
    except (ValueError, OverflowError):
        raise CompileError("Неверный или слишком большой числовой литерал") from None
    except SyntaxError as exc:
        raise CompileError("Не удалось скомпилировать конструкцию программы", getattr(exc, "lineno", 0)) from None


def _compile_st(source: str, il: bool = False) -> Compiled:
    from .compiler import emit_python
    return emit_python(parse_st(source, il))


def parse_st(source: str, il: bool = False):
    from .ir import Module, normalize_module
    parser = Parser(tokenize(source))
    units = parser.parse_units(il=il)
    names = [u.name.upper() for u in units]
    if len(set(names)) != len(names):
        raise CompileError("Имена программ, функций и блоков должны быть разными")
    for unit in units:
        for decl in unit.vars:
            if decl.name in parser.enum_literals:
                raise CompileError("Имя переменной совпадает с элементом перечисления", decl.line)
    return normalize_module(Module(units, parser.enum_literals, "IL" if il else "ST"))


def parse_value(text: str, type_name: str):
    """Значение входа из таблицы симуляции: литерал МЭК (TRUE, 5, 1.5, T#2s, 'текст')."""
    from .semantic import compatible

    try:
        tokens = tokenize(text.strip() or "0")
        parser = Parser(tokens)
        node = parser.parse_expression()
    except (ValueError, OverflowError, RecursionError):
        raise CompileError("Неверный или слишком большой литерал входа") from None
    if parser.tok.kind != "eof" or node[0] != "lit":
        raise CompileError(f"Ожидалось значение, например TRUE, 5, 1.5 или T#2s, а не «{text}»")
    literal_type = {"int": "DINT", "real": "LREAL", "str": "STRING", "time": "TIME", "bool": "BOOL"}.get(node[2], node[2])
    if not compatible(TypeSpec("elem", type_name), TypeSpec("elem", literal_type)):
        raise CompileError(f"Тип входа {literal_type} не соответствует {type_name}")
    try:
        return rt.wrap(node[1], type_name)
    except (ValueError, OverflowError, rt.IecError):
        raise CompileError(f"Нельзя представить вход как {type_name}") from None
