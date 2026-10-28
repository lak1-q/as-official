"""Компилятор Structured Text (МЭК 61131-3) в Python-код для песочницы.

Поддерживается: PROGRAM, FUNCTION, FUNCTION_BLOCK; секции VAR, VAR_INPUT, VAR_OUTPUT, VAR_TEMP, VAR CONSTANT
(адреса AT %… допускаются и игнорируются); элементарные типы, STRING, ARRAY[a..b] OF …, экземпляры
стандартных (TON, CTU…) и пользовательских блоков; операторы :=, IF, CASE, FOR, WHILE, REPEAT, EXIT,
CONTINUE, RETURN, вызовы функций и блоков; литералы чисел (16#FF, 2#1010, 1_000), REAL, TIME (T#1s500ms),
строк, TRUE/FALSE. Идентификаторы, как в МЭК, нечувствительны к регистру.

Сгенерированный код опирается на iec_runtime (runtime.py). Каждой строке Python сопоставлена строка ST
(line_map), чтобы ошибки выполнения показывать в терминах исходной программы.
"""
import re
from dataclasses import dataclass, field

from . import runtime as rt

SOURCE_LIMIT = 30_000


class CompileError(Exception):
    def __init__(self, message: str, line: int = 0, col: int = 0):
        super().__init__(message)
        self.message, self.line, self.col = message, line, col

    def to_dict(self) -> dict:
        return {"message": self.message, "line": self.line, "col": self.col}


# ================================================================ лексер

KEYWORDS = {
    "PROGRAM", "END_PROGRAM", "FUNCTION", "END_FUNCTION", "FUNCTION_BLOCK", "END_FUNCTION_BLOCK",
    "VAR", "VAR_INPUT", "VAR_OUTPUT", "VAR_IN_OUT", "VAR_TEMP", "VAR_GLOBAL", "VAR_EXTERNAL", "END_VAR",
    "CONSTANT", "RETAIN", "NON_RETAIN", "AT",
    "IF", "THEN", "ELSIF", "ELSE", "END_IF", "CASE", "OF", "END_CASE", "FOR", "TO", "BY", "DO", "END_FOR",
    "WHILE", "END_WHILE", "REPEAT", "UNTIL", "END_REPEAT", "EXIT", "CONTINUE", "RETURN",
    "TRUE", "FALSE", "AND", "OR", "XOR", "NOT", "MOD", "ARRAY",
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
        if ch.isalpha() or ch == "_":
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
                # INT#5, REAL#1.5 — тип отбрасываем, остаётся число
                advance(len(word) + 1)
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
                value = int(m.group(2).replace("_", ""), int(m.group(1)))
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
                tokens.append(Token("real", float(clean), start_line, start_col, text))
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
    tokens.append(Token("eof", None, line, col, "конец программы"))
    return tokens


# ================================================================ дерево разбора

ELEMENTARY = set(rt.INT_RANGES) | {"BOOL", "REAL", "LREAL", "TIME", "STRING"}


@dataclass
class TypeSpec:
    kind: str  # elem, array, fb
    name: str = ""
    low: int = 0
    high: int = 0
    elem: "TypeSpec | None" = None

    def label(self) -> str:
        if self.kind == "array":
            return f"ARRAY[{self.low}..{self.high}] OF {self.elem.label()}"
        return self.name


@dataclass
class VarDecl:
    name: str  # в нижнем регистре: идентификаторы МЭК нечувствительны к регистру
    type: TypeSpec
    init: object
    section: str
    line: int
    display: str = ""  # как написано в программе — для таблицы симуляции


@dataclass
class Pou:
    kind: str  # PROGRAM, FUNCTION, FUNCTION_BLOCK
    name: str
    line: int
    return_type: TypeSpec | None = None
    vars: list[VarDecl] = field(default_factory=list)
    body: list = field(default_factory=list)  # операторы ST или инструкции IL


# Выражения и операторы — кортежи: ("lit", value, type), ("var", name, line, col), ("member", base, name, line),
# ("index", base, [exprs], line), ("call", name, [(param|None, expr)], line, outputs), ("un", op, expr),
# ("bin", op, left, right).


class Parser:
    def __init__(self, tokens: list[Token]):
        self.tokens, self.pos = tokens, 0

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
            if self.is_kw("PROGRAM", "FUNCTION", "FUNCTION_BLOCK"):
                units.append(self.parse_pou(il))
            else:
                raise self.error("Ожидалось PROGRAM, FUNCTION или FUNCTION_BLOCK")
        if not any(u.kind == "PROGRAM" for u in units):
            raise CompileError("Нет программы: нужен блок PROGRAM … END_PROGRAM", 1, 1)
        return units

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
        while self.is_kw("CONSTANT", "RETAIN", "NON_RETAIN"):
            self.next()
        decls = []
        while not self.is_kw("END_VAR"):
            names = [self.expect_id("имя переменной")]
            while self.is_op(","):
                self.next()
                names.append(self.expect_id("имя переменной"))
            if self.is_kw("AT"):
                self.next()
                if self.tok.kind != "addr":
                    raise self.error("После AT ожидается адрес, например %IX0.0")
                self.next()
            self.expect_op(":")
            type_spec = self.parse_type()
            init = None
            if self.is_op(":="):
                self.next()
                init = self.parse_initializer()
            self.expect_op(";")
            decls.extend(VarDecl(t.value.lower(), type_spec, init, section, t.line, t.value) for t in names)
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
        if self.is_kw("ARRAY"):
            self.next()
            self.expect_op("[")
            low = self.parse_const_int()
            self.expect_op("..")
            high = self.parse_const_int()
            self.expect_op("]")
            self.expect_kw("OF")
            elem = self.parse_type()
            if high < low or high - low > 10_000:
                raise self.error("Неверные границы массива")
            return TypeSpec("array", low=low, high=high, elem=elem)
        token = self.expect_id("тип")
        name = token.value.upper()
        if name == "STRING" and self.is_op("["):
            self.next()
            self.parse_const_int()
            self.expect_op("]")
        if name in ELEMENTARY:
            return TypeSpec("elem", name)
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
            left = ("bin", "AND" if op == "&" else op, left, right)
        return left

    def parse_power(self):
        base = self.parse_unary()
        if self.is_op("**"):
            self.next()
            return ("bin", "**", base, self.parse_power())
        return base

    def parse_unary(self):
        if self.is_op("-"):
            self.next()
            operand = self.parse_unary()
            if operand[0] == "lit" and operand[2] in ("int", "real", "time"):
                return ("lit", -operand[1], operand[2])
            return ("un", "-", operand)
        if self.is_op("+"):
            self.next()
            return self.parse_unary()
        if self.is_kw("NOT"):
            self.next()
            return ("un", "NOT", self.parse_unary())
        return self.parse_postfix()

    def parse_postfix(self):
        token = self.tok
        if token.kind == "int":
            self.next()
            return ("lit", token.value, "int")
        if token.kind == "real":
            self.next()
            return ("lit", token.value, "real")
        if token.kind == "time":
            self.next()
            return ("lit", token.value, "time")
        if token.kind == "str":
            self.next()
            return ("lit", token.value, "str")
        if self.is_kw("TRUE", "FALSE"):
            self.next()
            return ("lit", token.value == "TRUE", "bool")
        if self.is_op("("):
            self.next()
            inner = self.parse_expression()
            self.expect_op(")")
            return inner
        if token.kind != "id":
            raise self.error(f"Ожидалось значение, а встретилось «{token.text}»")
        self.next()
        node = ("var", token.value.lower(), token.line, token.col)
        while True:
            if self.is_op("("):
                if node[0] != "var":
                    raise self.error("Вызывать можно только по имени")
                node = self.parse_call_args(node[1], token.line)
            elif self.is_op("."):
                self.next()
                member = self.expect_id("имя выхода блока")
                node = ("member", node, member.value.lower(), member.line)
            elif self.is_op("["):
                self.next()
                idx = [self.parse_expression()]
                while self.is_op(","):
                    self.next()
                    idx.append(self.parse_expression())
                self.expect_op("]")
                node = ("index", node, idx, token.line)
            else:
                return node

    def parse_call_args(self, name: str, line: int):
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
        return ("call", name, args, line, outputs)


# ================================================================ генерация Python

STD_FUNCTIONS = {
    "ABS", "SQRT", "LN", "LOG", "EXP", "SIN", "COS", "TAN", "ASIN", "ACOS", "ATAN", "TRUNC", "MIN", "MAX",
    "LIMIT", "SEL", "MUX", "MOVE", "LEN", "CONCAT", "LEFT", "RIGHT", "MID", "NOW",
}
STD_PARAMS = {"LIMIT": ["mn", "in", "mx"], "SEL": ["g", "in0", "in1"], "LEFT": ["in", "l"], "RIGHT": ["in", "l"], "MID": ["in", "l", "p"]}
FB_MEMBERS = {
    "TON": {"in": "BOOL", "pt": "TIME", "q": "BOOL", "et": "TIME"},
    "TOF": {"in": "BOOL", "pt": "TIME", "q": "BOOL", "et": "TIME"},
    "TP": {"in": "BOOL", "pt": "TIME", "q": "BOOL", "et": "TIME"},
    "R_TRIG": {"clk": "BOOL", "q": "BOOL"}, "F_TRIG": {"clk": "BOOL", "q": "BOOL"},
    "CTU": {"cu": "BOOL", "r": "BOOL", "pv": "INT", "q": "BOOL", "cv": "INT"},
    "CTD": {"cd": "BOOL", "ld": "BOOL", "pv": "INT", "q": "BOOL", "cv": "INT"},
    "CTUD": {"cu": "BOOL", "cd": "BOOL", "r": "BOOL", "ld": "BOOL", "pv": "INT", "qu": "BOOL", "qd": "BOOL", "cv": "INT"},
    "SR": {"s1": "BOOL", "r": "BOOL", "q1": "BOOL"}, "RS": {"s": "BOOL", "r1": "BOOL", "q1": "BOOL"},
}
CONVERSION = re.compile(r"^([A-Z]+)_TO_([A-Z]+)$")
PY_OPS = {"=": "==", "<>": "!=", "<": "<", ">": ">", "<=": "<=", ">=": ">=", "+": "+", "-": "-", "*": "*"}
RT_OPS = {"OR": "rt.or_", "XOR": "rt.xor", "AND": "rt.and_", "/": "rt.div", "MOD": "rt.mod", "**": "rt.power"}


@dataclass
class Symbol:
    py: str  # выражение Python для доступа
    type: TypeSpec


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
        if spec.kind == "array":
            self.check_type(spec.elem, line)
            if spec.elem.kind == "fb":
                raise CompileError("Массивы функциональных блоков не поддерживаются", line)
        elif spec.kind == "fb" and spec.name not in rt.STANDARD_FBS and spec.name not in self.blocks:
            raise CompileError(f"Неизвестный тип {spec.name}", line)

    def initial(self, spec: TypeSpec, init, scope: dict, line: int) -> str:
        if spec.kind == "fb":
            if init is not None:
                raise CompileError("Экземпляру блока нельзя задать начальное значение", line)
            return f"rt.{spec.name}()" if spec.name in rt.STANDARD_FBS else f"FB_{spec.name}()"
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
        if spec is None or spec.kind != "elem":
            return code
        return f"rt.wrap({code}, {spec.name!r})"

    def declare(self, pou: Pou, prefix: str) -> dict[str, Symbol]:
        scope: dict[str, Symbol] = {}
        for decl in pou.vars:
            if decl.name in scope:
                raise CompileError(f"Переменная {decl.name} объявлена дважды", decl.line)
            self.check_type(decl.type, decl.line)
            scope[decl.name] = Symbol(f"{prefix}v_{decl.name}", decl.type)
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
        columns, variables = [], {}
        for decl in program.vars:
            if decl.name.startswith("_"):
                continue  # служебные переменные (детекторы фронтов, флаги SFC) в таблицу не выводим
            spec = decl.type
            label = decl.display or decl.name
            if spec.kind == "elem":
                columns.append(TraceColumn(label, f"p.v_{decl.name}", spec.name))
                variables[decl.name] = spec.name
            elif spec.kind == "array":
                columns.append(TraceColumn(label, f"p.v_{decl.name}", "ARRAY"))
            elif spec.name in rt.FB_OUTPUTS:
                for out in rt.FB_OUTPUTS[spec.name]:
                    columns.append(TraceColumn(f"{label}.{out.upper()}", f"p.v_{decl.name}.v_{out}", FB_MEMBERS[spec.name][out]))
            else:
                for inner in self.blocks[spec.name].vars:
                    if inner.section == "VAR_OUTPUT" and inner.type.kind == "elem":
                        columns.append(TraceColumn(f"{label}.{inner.display or inner.name}", f"p.v_{decl.name}.v_{inner.name}", inner.type.name))
        return Compiled("\n".join(self.lines) + "\n", self.line_map, program.name, columns, variables)

    def gen_class(self, pou: Pou, class_name: str, base: str, method: str) -> dict[str, Symbol]:
        scope = self.declare(pou, "s.")
        init_scope = {k: Symbol(v.py.replace("s.", "self.", 1), v.type) for k, v in scope.items()}
        self.emit(f"class {class_name}({base}):", 0, pou.line)
        self.emit("def __init__(self):", 1)
        for decl in pou.vars:
            self.emit(f"self.v_{decl.name} = {self.initial(decl.type, decl.init, init_scope, decl.line)}", 2, decl.line)
        self.emit("pass", 2)
        self.emit("", 0)
        self.emit(f"def {method}(self):", 1)
        self.emit("s = self", 2)
        # Временные переменные (VAR_TEMP) обнуляются в начале каждого вызова.
        for decl in pou.vars:
            if decl.section == "VAR_TEMP":
                self.emit(f"s.v_{decl.name} = {self.initial(decl.type, decl.init, scope, decl.line)}", 2, decl.line)
        self.statements(pou.body, scope, 2, pou)
        self.emit("return", 2)
        self.emit("", 0)
        return scope

    def gen_block(self, pou: Pou) -> None:
        self.gen_class(pou, f"FB_{pou.name.upper()}", base="rt.FunctionBlock", method="body")

    def gen_function(self, pou: Pou) -> None:
        name = pou.name.lower()
        scope = {decl.name: Symbol(f"v_{decl.name}", decl.type) for decl in pou.vars}
        if name in scope:
            raise CompileError("Имя переменной совпадает с именем функции", pou.line)
        scope[name] = Symbol(f"v_{name}", pou.return_type)
        inputs = [d for d in pou.vars if d.section == "VAR_INPUT"]
        params = ", ".join(f"v_{d.name}=None" for d in inputs)
        self.emit(f"def F_{pou.name.upper()}({params}):", 0, pou.line)
        for d in inputs:
            self.emit(f"v_{d.name} = {self.initial(d.type, d.init, scope, d.line)} if v_{d.name} is None else {self.wrapped(f'v_{d.name}', d.type)}", 1, d.line)
        for d in pou.vars:
            if d.section != "VAR_INPUT":
                self.check_type(d.type, d.line)
                self.emit(f"v_{d.name} = {self.initial(d.type, d.init, scope, d.line)}", 1, d.line)
        self.emit(f"v_{name} = {self.initial(pou.return_type, None, scope, pou.line)}", 1)
        self.statements(pou.body, scope, 1, pou)
        self.emit(f"return v_{name}", 1)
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
            increment = f"{var} = {var} + {step}"
            self.loops.append(increment)
            self.statements(stmt[5], scope, indent + 1, pou)
            self.loops.pop()
            self.emit(increment, indent + 1, line)
        elif kind == "while":
            self.emit(f"while {self.expr(stmt[1], scope)}:", indent, line)
            self.loops.append(None)
            self.statements(stmt[2], scope, indent + 1, pou)
            self.loops.pop()
        elif kind == "repeat":
            self.emit("while True:", indent, line)
            self.loops.append(None)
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
            self.emit(f"return v_{pou.name.lower()}" if pou.kind == "FUNCTION" else "return", indent, line)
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
            for param, value in args:
                if param is None:
                    raise CompileError("Входы блока передаются по имени: T1(IN := x, PT := T#1s)", line)
                if param not in members:
                    raise CompileError(f"У блока {symbol.type.name} нет входа {param.upper()}", line)
                parts.append(f"v_{param}={self.wrapped(self.expr(value, scope), TypeSpec('elem', members[param]))}")
            self.emit(f"{symbol.py}({', '.join(parts)})", indent, line)
            for param, target in outputs:
                if param not in members:
                    raise CompileError(f"У блока {symbol.type.name} нет выхода {param.upper()}", line)
                lhs, spec = self.lvalue(target, scope)
                self.emit(f"{lhs} = {self.wrapped(f'{symbol.py}.v_{param}', spec)}", indent, line)
            return
        if outputs:
            raise CompileError("Выходы «=>» есть только у функциональных блоков", line)
        self.emit(self.expr(call, scope), indent, line)

    def fb_members(self, spec: TypeSpec, line: int) -> dict[str, str]:
        if spec.name in FB_MEMBERS:
            return FB_MEMBERS[spec.name]
        block = self.blocks.get(spec.name)
        if block is None:
            raise CompileError(f"Неизвестный блок {spec.name}", line)
        return {d.name: (d.type.name if d.type.kind == "elem" else "ANY") for d in block.vars if d.section in ("VAR_INPUT", "VAR_OUTPUT", "VAR_IN_OUT")}

    def lvalue(self, node, scope: dict) -> tuple[str, TypeSpec | None]:
        kind = node[0]
        if kind == "var":
            symbol = scope.get(node[1])
            if symbol is None:
                raise CompileError(f"Переменная {node[1]} не объявлена", node[2], node[3])
            if symbol.type.kind == "fb":
                raise CompileError(f"{node[1]} — экземпляр блока, ему нельзя присвоить значение", node[2], node[3])
            return symbol.py, symbol.type
        if kind == "index":
            return self.index_expr(node, scope)
        if kind == "member":
            code, spec = self.member_expr(node, scope)
            return code, spec
        raise CompileError("Слева от «:=» должна быть переменная", node[-1] if isinstance(node[-1], int) else 0)

    # ---------------------------------------------------------------- выражения
    def index_expr(self, node, scope: dict) -> tuple[str, TypeSpec]:
        if node[1][0] == "var" and node[1][1] not in scope:
            raise CompileError(f"Переменная {node[1][1]} не объявлена", node[1][2], node[1][3])
        base, spec = self.lvalue(node[1], scope)
        if spec is None or spec.kind != "array":
            raise CompileError("Индекс можно брать только у массива", node[3])
        if len(node[2]) != 1:
            raise CompileError("Поддерживаются только одномерные массивы", node[3])
        return f"{base}[rt.index({self.expr(node[2][0], scope)}, {spec.low}, {spec.high})]", spec.elem

    def member_expr(self, node, scope: dict) -> tuple[str, TypeSpec]:
        base = node[1]
        if base[0] != "var" or base[1] not in scope:
            raise CompileError("Обращение через точку — только к выходам экземпляра блока", node[3])
        symbol = scope[base[1]]
        if symbol.type.kind != "fb":
            raise CompileError(f"{base[1]} — не функциональный блок", node[3])
        members = self.fb_members(symbol.type, node[3])
        if node[2] not in members:
            raise CompileError(f"У блока {symbol.type.name} нет входа или выхода {node[2].upper()}", node[3])
        member_type = members[node[2]]
        return f"{symbol.py}.v_{node[2]}", TypeSpec("elem", member_type) if member_type in ELEMENTARY else None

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

    def ordered_args(self, upper: str, args: list, line: int, scope: dict) -> list[str]:
        if all(param is None for param, _ in args):
            return [self.expr(value, scope) for _, value in args]
        if upper in self.functions:
            order = [d.name for d in self.functions[upper].vars if d.section == "VAR_INPUT"]
        else:
            order = STD_PARAMS.get(upper)
        if not order:
            raise CompileError(f"У функции {upper} аргументы передаются по порядку, без имён", line)
        named = {param: value for param, value in args if param}
        unknown = set(named) - set(order)
        if unknown:
            raise CompileError(f"У функции {upper} нет параметра {sorted(unknown)[0].upper()}", line)
        if upper in self.functions:
            return [f"v_{p}={self.expr(named[p], scope)}" for p in order if p in named]
        missing = [p for p in order if p not in named]
        if missing:
            raise CompileError(f"Не задан параметр {missing[0].upper()} функции {upper}", line)
        return [self.expr(named[p], scope) for p in order]


def compile_st(source: str, il: bool = False) -> Compiled:
    units = Parser(tokenize(source)).parse_units(il=il)
    names = [u.name.upper() for u in units]
    if len(set(names)) != len(names):
        raise CompileError("Имена программ, функций и блоков должны быть разными")
    generator = Generator(units)
    compiled = generator.generate()
    compile(compiled.code, "program.py", "exec")  # самопроверка: сгенерированный код синтаксически верен
    return compiled


def parse_value(text: str, type_name: str):
    """Значение входа из таблицы симуляции: литерал МЭК (TRUE, 5, 1.5, T#2s, 'текст')."""
    tokens = tokenize(text.strip() or "0")
    parser = Parser(tokens)
    node = parser.parse_expression()
    if parser.tok.kind != "eof" or node[0] != "lit":
        raise CompileError(f"Ожидалось значение, например TRUE, 5, 1.5 или T#2s, а не «{text}»")
    return rt.wrap(node[1], type_name)
