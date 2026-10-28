"""Среда выполнения программ МЭК 61131-3 в песочнице (файл копируется туда как iec_runtime.py).

Компиляторы (st_compiler, il_compiler) переводят программу в Python-код, который опирается на этот модуль:
арифметика по правилам МЭК, переполнение целых типов, стандартные функции и функциональные блоки.
Время — миллисекунды от начала симуляции; его выставляет обвязка перед каждым циклом (NOW_MS).
"""
import math

NOW_MS = 0


class IecError(Exception):
    """Ошибка выполнения программы ПЛК (деление на ноль, выход за границы массива…)."""


# ---------------------------------------------------------------- типы

INT_RANGES = {
    "SINT": (-(2**7), 2**7 - 1), "INT": (-(2**15), 2**15 - 1), "DINT": (-(2**31), 2**31 - 1), "LINT": (-(2**63), 2**63 - 1),
    "USINT": (0, 2**8 - 1), "UINT": (0, 2**16 - 1), "UDINT": (0, 2**32 - 1), "ULINT": (0, 2**64 - 1),
    "BYTE": (0, 2**8 - 1), "WORD": (0, 2**16 - 1), "DWORD": (0, 2**32 - 1), "LWORD": (0, 2**64 - 1),
}
REAL_TYPES = ("REAL", "LREAL")


def wrap(value, type_name):
    """Приведение значения к типу переменной при присваивании (целые — с переполнением, как в ПЛК)."""
    if type_name == "BOOL":
        return bool(value)
    if type_name in REAL_TYPES:
        return float(value)
    if type_name in INT_RANGES:
        if isinstance(value, float):
            if math.isnan(value) or math.isinf(value):
                raise IecError("Нельзя записать бесконечность или NaN в целую переменную")
            value = int(value)  # отбрасывание дробной части
        low, high = INT_RANGES[type_name]
        span = high - low + 1
        return (int(value) - low) % span + low
    if type_name == "TIME":
        return int(value)
    if type_name == "STRING":
        return str(value)
    return value


def default(type_name):
    if type_name == "BOOL":
        return False
    if type_name in REAL_TYPES:
        return 0.0
    if type_name == "STRING":
        return ""
    return 0


# ---------------------------------------------------------------- операции

def div(a, b):
    if b == 0:
        raise IecError("Деление на ноль")
    if isinstance(a, int) and isinstance(b, int) and not isinstance(a, bool):
        q = abs(a) // abs(b)  # целое деление в МЭК отбрасывает дробную часть (к нулю)
        return q if (a >= 0) == (b >= 0) else -q
    return a / b


def mod(a, b):
    if b == 0:
        raise IecError("Деление на ноль (MOD)")
    return a - div(a, b) * b


def power(a, b):
    return float(a) ** b


def and_(a, b):
    return (a and b) if isinstance(a, bool) and isinstance(b, bool) else int(a) & int(b)


def or_(a, b):
    return (a or b) if isinstance(a, bool) and isinstance(b, bool) else int(a) | int(b)


def xor(a, b):
    return (a != b) if isinstance(a, bool) and isinstance(b, bool) else int(a) ^ int(b)


def not_(a):
    return (not a) if isinstance(a, bool) else ~int(a)


def index(i, low, high):
    if not low <= i <= high:
        raise IecError(f"Индекс {i} вне границ массива [{low}..{high}]")
    return i - low


# ---------------------------------------------------------------- стандартные функции

def CONV(value, target):
    """Преобразования вида INT_TO_REAL, REAL_TO_INT (с округлением), BOOL_TO_INT…"""
    if target in INT_RANGES and isinstance(value, float):
        value = round(value)  # REAL_TO_INT округляет
    if target == "STRING":
        return to_string(value)
    return wrap(value, target)


def to_string(value):
    if isinstance(value, bool):
        return "TRUE" if value else "FALSE"
    return str(value)


def ABS(x):
    return abs(x)


def SQRT(x):
    if x < 0:
        raise IecError("SQRT от отрицательного числа")
    return math.sqrt(x)


def LN(x):
    return math.log(x)


def LOG(x):
    return math.log10(x)


def EXP(x):
    return math.exp(x)


def SIN(x):
    return math.sin(x)


def COS(x):
    return math.cos(x)


def TAN(x):
    return math.tan(x)


def ASIN(x):
    return math.asin(x)


def ACOS(x):
    return math.acos(x)


def ATAN(x):
    return math.atan(x)


def TRUNC(x):
    return int(x)


def MIN(*xs):
    return min(xs)


def MAX(*xs):
    return max(xs)


def LIMIT(mn, x, mx):
    return max(mn, min(x, mx))


def SEL(g, in0, in1):
    return in1 if g else in0


def MUX(k, *xs):
    if not 0 <= k < len(xs):
        raise IecError(f"MUX: нет входа с номером {k}")
    return xs[k]


def MOVE(x):
    return x


def LEN(s):
    return len(s)


def CONCAT(*parts):
    return "".join(to_string(p) for p in parts)


def LEFT(s, n):
    return s[:n]


def RIGHT(s, n):
    return s[len(s) - n:] if n > 0 else ""


def MID(s, n, p):
    return s[p - 1:p - 1 + n]


def NOW():
    """Нестандартное расширение: время от начала симуляции (TIME), пригодится в SFC."""
    return NOW_MS


# ---------------------------------------------------------------- функциональные блоки

class FunctionBlock:
    """База блоков: вызов задаёт входы (не переданные сохраняют прежние значения) и выполняет тело."""

    def __call__(self, **inputs):
        for name, value in inputs.items():
            setattr(self, name, value)
        self.body()

    def body(self):
        pass


class TON(FunctionBlock):
    def __init__(self):
        self.v_in, self.v_pt, self.v_q, self.v_et = False, 0, False, 0
        self._start = None

    def body(self):
        if self.v_in:
            if self._start is None:
                self._start = NOW_MS
            self.v_et = min(NOW_MS - self._start, self.v_pt)
            self.v_q = self.v_et >= self.v_pt
        else:
            self._start, self.v_et, self.v_q = None, 0, False


class TOF(FunctionBlock):
    def __init__(self):
        self.v_in, self.v_pt, self.v_q, self.v_et = False, 0, False, 0
        self._start = None

    def body(self):
        if self.v_in:
            self._start, self.v_et, self.v_q = None, 0, True
        elif self.v_q:
            if self._start is None:
                self._start = NOW_MS
            self.v_et = min(NOW_MS - self._start, self.v_pt)
            self.v_q = self.v_et < self.v_pt


class TP(FunctionBlock):
    def __init__(self):
        self.v_in, self.v_pt, self.v_q, self.v_et = False, 0, False, 0
        self._start, self._prev = None, False

    def body(self):
        if self.v_in and not self._prev and self._start is None:
            self._start = NOW_MS
        if self._start is not None:
            self.v_et = min(NOW_MS - self._start, self.v_pt)
            self.v_q = self.v_et < self.v_pt
            if not self.v_q and not self.v_in:
                self._start, self.v_et = None, 0
        self._prev = self.v_in


class R_TRIG(FunctionBlock):
    def __init__(self):
        self.v_clk, self.v_q, self._m = False, False, False

    def body(self):
        self.v_q = self.v_clk and not self._m
        self._m = self.v_clk


class F_TRIG(FunctionBlock):
    def __init__(self):
        self.v_clk, self.v_q, self._m = False, False, False

    def body(self):
        self.v_q = not self.v_clk and self._m
        self._m = self.v_clk


class CTU(FunctionBlock):
    def __init__(self):
        self.v_cu, self.v_r, self.v_pv, self.v_q, self.v_cv = False, False, 0, False, 0
        self._prev = False

    def body(self):
        if self.v_r:
            self.v_cv = 0
        elif self.v_cu and not self._prev:
            self.v_cv += 1
        self._prev = self.v_cu
        self.v_q = self.v_cv >= self.v_pv


class CTD(FunctionBlock):
    def __init__(self):
        self.v_cd, self.v_ld, self.v_pv, self.v_q, self.v_cv = False, False, 0, False, 0
        self._prev = False

    def body(self):
        if self.v_ld:
            self.v_cv = self.v_pv
        elif self.v_cd and not self._prev:
            self.v_cv -= 1
        self._prev = self.v_cd
        self.v_q = self.v_cv <= 0


class CTUD(FunctionBlock):
    def __init__(self):
        self.v_cu, self.v_cd, self.v_r, self.v_ld, self.v_pv = False, False, False, False, 0
        self.v_qu, self.v_qd, self.v_cv = False, False, 0
        self._pu, self._pd = False, False

    def body(self):
        if self.v_r:
            self.v_cv = 0
        elif self.v_ld:
            self.v_cv = self.v_pv
        else:
            if self.v_cu and not self._pu:
                self.v_cv += 1
            if self.v_cd and not self._pd:
                self.v_cv -= 1
        self._pu, self._pd = self.v_cu, self.v_cd
        self.v_qu, self.v_qd = self.v_cv >= self.v_pv, self.v_cv <= 0


class SR(FunctionBlock):
    """Триггер с приоритетом установки."""

    def __init__(self):
        self.v_s1, self.v_r, self.v_q1 = False, False, False

    def body(self):
        self.v_q1 = self.v_s1 or (not self.v_r and self.v_q1)


class RS(FunctionBlock):
    """Триггер с приоритетом сброса."""

    def __init__(self):
        self.v_s, self.v_r1, self.v_q1 = False, False, False

    def body(self):
        self.v_q1 = not self.v_r1 and (self.v_s or self.v_q1)


STANDARD_FBS = {
    "TON": TON, "TOF": TOF, "TP": TP, "R_TRIG": R_TRIG, "F_TRIG": F_TRIG,
    "CTU": CTU, "CTD": CTD, "CTUD": CTUD, "SR": SR, "RS": RS,
}
# Выходы стандартных блоков, которые попадают в таблицу трассировки.
FB_OUTPUTS = {
    "TON": ("q", "et"), "TOF": ("q", "et"), "TP": ("q", "et"), "R_TRIG": ("q",), "F_TRIG": ("q",),
    "CTU": ("q", "cv"), "CTD": ("q", "cv"), "CTUD": ("qu", "qd", "cv"), "SR": ("q1",), "RS": ("q1",),
}


def format_value(value, type_name=None):
    """Значение для таблицы: TIME — как T#…, REAL — коротко."""
    if isinstance(value, bool):
        return value
    if type_name == "TIME":
        return format_time(value)
    if isinstance(value, float):
        return round(value, 6)
    if isinstance(value, list):
        return "[" + ", ".join(str(format_value(v)) for v in value) + "]"
    return value


def format_time(ms):
    if ms == 0:
        return "T#0ms"
    sign, ms = ("-", -ms) if ms < 0 else ("", ms)
    parts = []
    for unit, size in (("d", 86_400_000), ("h", 3_600_000), ("m", 60_000), ("s", 1000), ("ms", 1)):
        if ms >= size:
            parts.append(f"{ms // size}{unit}")
            ms %= size
    return f"T#{sign}{''.join(parts)}"
