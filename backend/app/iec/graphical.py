"""Графические языки МЭК 61131-3 (LD, FBD, SFC): модель из редактора → текст на ST.

Дальше программа идёт по общему пути: компилятор ST → песочница. Пользователь видит сгенерированный ST,
а ошибки компиляции сопоставляются с элементами схемы (origins: строка ST → «ступень 2», «сеть 1», «шаг Run»).

Модели (JSON):
  LD:  {variables, rungs: [{blocks: [[ [контакт, …] , … ], …], coil: {...}, comment?}]}
       ступень = последовательность блоков; блок = параллельные ветви; ветвь = последовательные контакты.
       контакт {var, kind: no|nc|p|n}; катушка {var, kind: out|neg|set|reset|ton|tof|tp|ctu, pt?, pv?, reset?}
  FBD: {variables, networks: [{target, expr: узел}]}
       узел {kind: var, name} | {kind: const, value} | {kind: op, op, args: [узлы]}
            | {kind: fb, type, instance, inputs: {вход: узел}, output}
  SFC: {variables, steps: [{name, initial?, actions: [{qualifier: N|S|R|P, var? | code?}]}],
        transitions: [{from, to, condition}]}
"""
import re

from . import runtime as rt
from .st_compiler import ELEMENTARY, FB_MEMBERS, CompileError, Parser, tokenize

IDENT = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*$")
MEMBER = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)?$")
MAX_ELEMENTS = 400


class ModelError(CompileError):
    """Ошибка в схеме (до генерации ST)."""


class StBuilder:
    """Собирает текст ST и запоминает, к какому элементу схемы относится каждая строка."""

    def __init__(self):
        self.lines: list[str] = []
        self.origins: dict[int, str] = {}

    def add(self, text: str, origin: str = "") -> None:
        self.lines.append(text)
        if origin:
            self.origins[len(self.lines)] = origin

    def text(self) -> str:
        return "\n".join(self.lines) + "\n"


def _ident(value, what: str) -> str:
    if not isinstance(value, str) or not IDENT.match(value):
        raise ModelError(f"{what}: «{value}» — недопустимое имя (латиница, цифры и _, не с цифры)")
    return value


def _literal(value, what: str) -> str:
    """Константа — ровно один литерал ST (TRUE, 5, 1.5, T#2s, 'текст'): лишний код в схему не протащить."""
    text = str(value).strip()
    try:
        tokens = tokenize(text)
    except CompileError as exc:
        raise ModelError(f"{what}: {exc.message}") from None
    if len(tokens) == 3 and tokens[0].kind == "op" and tokens[0].value == "-" and tokens[1].kind in ("int", "real", "time"):
        return text
    if len(tokens) != 2 or not (tokens[0].kind in ("int", "real", "time", "str") or tokens[0].value in ("TRUE", "FALSE")):
        raise ModelError(f"{what}: «{text}» — ожидалось значение, например TRUE, 5, 1.5 или T#2s")
    return text


def _expression(text, what: str) -> str:
    """Условие перехода SFC — одно выражение ST."""
    text = str(text or "").strip()
    if not text:
        raise ModelError(f"{what}: условие не задано")
    try:
        parser = Parser(tokenize(text))
        parser.parse_expression()
        if parser.tok.kind != "eof":
            raise ModelError(f"{what}: лишнее в условии — «{parser.tok.text}»")
    except ModelError:
        raise
    except CompileError as exc:
        raise ModelError(f"{what}: {exc.message}") from None
    return text


def _variables(model: dict, builder: StBuilder, extra: list[tuple[str, str, str]]) -> set[str]:
    """Секция VAR: переменные пользователя и служебные экземпляры (таймеры, детекторы фронтов, флаги шагов)."""
    declared: dict[str, str] = {}
    builder.add("VAR")
    items = model.get("variables") or []
    if not isinstance(items, list) or len(items) > MAX_ELEMENTS:
        raise ModelError("variables: нужен список переменных")
    for item in items:
        name = _ident(item.get("name"), "Переменная")
        type_name = str(item.get("type", "BOOL")).upper()
        if type_name not in ELEMENTARY:
            raise ModelError(f"Переменная {name}: неизвестный тип {type_name}")
        if name.lower() in declared:
            raise ModelError(f"Переменная {name} объявлена дважды")
        init = item.get("init")
        suffix = f" := {_literal(init, f'Начальное значение {name}')}" if init not in (None, "") else ""
        builder.add(f"    {name} : {type_name}{suffix};", f"переменная {name}")
        declared[name.lower()] = type_name
    for name, type_name, origin in extra:
        if name.lower() in declared:
            if declared[name.lower()] != type_name:
                raise ModelError(f"Имя {name} уже занято переменной типа {declared[name.lower()]}, а нужен {type_name}")
            continue
        builder.add(f"    {name} : {type_name};", origin)
        declared[name.lower()] = type_name
    builder.add("END_VAR")
    return set(declared)


# ================================================================ LD

CONTACTS = {"no", "nc", "p", "n"}
COILS = {"out", "neg", "set", "reset", "ton", "tof", "tp", "ctu"}
TIMER_COILS = {"ton": "TON", "tof": "TOF", "tp": "TP"}


def ld_to_st(model: dict) -> tuple[str, dict[int, str]]:
    rungs = model.get("rungs") or []
    if not isinstance(rungs, list) or not rungs:
        raise ModelError("В схеме нет ни одной ступени")
    extra, edges, body = [], 0, []
    for n, rung in enumerate(rungs, 1):
        origin = f"ступень {n}"
        coil = rung.get("coil") or {}
        kind = coil.get("kind", "out")
        if kind not in COILS:
            raise ModelError(f"{origin}: неизвестный тип катушки {kind}")
        target = _ident(coil.get("var"), f"{origin}, катушка")
        if kind in TIMER_COILS:
            extra.append((target, TIMER_COILS[kind], origin))
        elif kind == "ctu":
            extra.append((target, "CTU", origin))
        pre, terms = [], []
        blocks = rung.get("blocks") or []
        if len(blocks) > 50:
            raise ModelError(f"{origin}: слишком много элементов")
        for block in blocks:
            branches = []
            for branch in block or []:
                contacts = []
                for contact in branch or []:
                    var = contact.get("var")
                    if not isinstance(var, str) or not MEMBER.match(var):
                        raise ModelError(f"{origin}: у контакта не задана переменная")
                    ckind = contact.get("kind", "no")
                    if ckind not in CONTACTS:
                        raise ModelError(f"{origin}: неизвестный тип контакта {ckind}")
                    if ckind in ("p", "n"):
                        edges += 1
                        edge = f"_edge{edges}"
                        extra.append((edge, "R_TRIG" if ckind == "p" else "F_TRIG", origin))
                        pre.append(f"{edge}(CLK := {var});")
                        contacts.append(f"{edge}.Q")
                    else:
                        contacts.append(f"NOT {var}" if ckind == "nc" else var)
                if contacts:
                    branches.append(" AND ".join(contacts))
            if branches:
                terms.append(branches[0] if len(branches) == 1 else "(" + " OR ".join(f"({b})" for b in branches) + ")")
        logic = " AND ".join(terms) if terms else "TRUE"
        lines = [f"(* Ступень {n}{': ' + str(rung['comment']) if rung.get('comment') else ''} *)"] + pre
        if kind == "out":
            lines.append(f"{target} := {logic};")
        elif kind == "neg":
            lines.append(f"{target} := NOT ({logic});")
        elif kind in ("set", "reset"):
            lines.append(f"IF {logic} THEN {target} := {'TRUE' if kind == 'set' else 'FALSE'}; END_IF")
        elif kind in TIMER_COILS:
            pt = _literal(coil.get("pt") or "T#1s", f"{origin}, время таймера")
            lines.append(f"{target}(IN := {logic}, PT := {pt});")
        else:
            pv = _literal(coil.get("pv") or "10", f"{origin}, уставка счётчика")
            reset = coil.get("reset")
            reset_part = f", R := {_ident(reset, f'{origin}, сброс счётчика')}" if reset else ""
            lines.append(f"{target}(CU := {logic}{reset_part}, PV := {pv});")
        body.append((lines, origin))
    builder = StBuilder()
    builder.add("PROGRAM LD_Program")
    _variables(model, builder, extra)
    for lines, origin in body:
        for line in lines:
            builder.add(line, origin)
    builder.add("END_PROGRAM")
    return builder.text(), builder.origins


# ================================================================ FBD

FBD_OPS = {
    "AND": ("infix", "AND", 2), "OR": ("infix", "OR", 2), "XOR": ("infix", "XOR", 2),
    "ADD": ("infix", "+", 2), "MUL": ("infix", "*", 2), "SUB": ("binary", "-", 2), "DIV": ("binary", "/", 2),
    "MOD": ("binary", "MOD", 2), "GT": ("binary", ">", 2), "GE": ("binary", ">=", 2), "LT": ("binary", "<", 2),
    "LE": ("binary", "<=", 2), "EQ": ("binary", "=", 2), "NE": ("binary", "<>", 2),
    "NOT": ("unary", "NOT", 1), "MOVE": ("call", "MOVE", 1), "ABS": ("call", "ABS", 1),
    "MIN": ("call", "MIN", 2), "MAX": ("call", "MAX", 2), "SEL": ("call", "SEL", 3), "LIMIT": ("call", "LIMIT", 3),
}


def fbd_to_st(model: dict) -> tuple[str, dict[int, str]]:
    networks = model.get("networks") or []
    if not isinstance(networks, list) or not networks:
        raise ModelError("В схеме нет ни одной сети")
    extra, instances, body = [], set(), []
    counter = [0]

    def node_st(node, origin: str, pre: list[str], depth: int = 0) -> str:
        counter[0] += 1
        if counter[0] > MAX_ELEMENTS or depth > 30:
            raise ModelError(f"{origin}: схема слишком большая")
        if not isinstance(node, dict):
            raise ModelError(f"{origin}: пустой вход блока")
        kind = node.get("kind")
        if kind == "var":
            name = node.get("name")
            if not isinstance(name, str) or not MEMBER.match(name):
                raise ModelError(f"{origin}: у входа не выбрана переменная")
            return name
        if kind == "const":
            return _literal(node.get("value"), f"{origin}, константа")
        if kind == "op":
            op = str(node.get("op", "")).upper()
            if op not in FBD_OPS:
                raise ModelError(f"{origin}: неизвестный блок {op}")
            style, symbol, minimum = FBD_OPS[op]
            args = [node_st(a, origin, pre, depth + 1) for a in node.get("args") or []]
            fixed = style in ("binary", "unary") or op in ("SEL", "LIMIT", "MOVE", "ABS")
            if len(args) < minimum or (fixed and len(args) != minimum):
                raise ModelError(f"{origin}: у блока {op} должно быть {'ровно' if fixed else 'не меньше'} {minimum} вх.")
            if style == "unary":
                return f"NOT ({args[0]})"
            if style in ("infix", "binary"):
                return "(" + f" {symbol} ".join(f"({a})" for a in args) + ")"
            return f"{symbol}({', '.join(args)})"
        if kind == "fb":
            fb_type = str(node.get("type", "")).upper()
            if fb_type not in rt.STANDARD_FBS:
                raise ModelError(f"{origin}: неизвестный функциональный блок {fb_type}")
            instance = _ident(node.get("instance"), f"{origin}, имя экземпляра {fb_type}")
            if instance.lower() in instances:
                raise ModelError(f"{origin}: экземпляр {instance} уже используется — у каждого блока своё имя")
            instances.add(instance.lower())
            extra.append((instance, fb_type, origin))
            members = FB_MEMBERS[fb_type]
            outputs = set(rt.FB_OUTPUTS[fb_type])
            parts = []
            for param, value in (node.get("inputs") or {}).items():
                key = str(param).lower()
                if key not in members or key in outputs:
                    raise ModelError(f"{origin}: у блока {fb_type} нет входа {param}")
                parts.append(f"{key.upper()} := {node_st(value, origin, pre, depth + 1)}")
            pre.append(f"{instance}({', '.join(parts)});")
            output = str(node.get("output") or rt.FB_OUTPUTS[fb_type][0]).lower()
            if output not in outputs:
                raise ModelError(f"{origin}: у блока {fb_type} нет выхода {output.upper()}")
            return f"{instance}.{output.upper()}"
        raise ModelError(f"{origin}: неизвестный элемент схемы")

    for n, network in enumerate(networks, 1):
        origin = f"сеть {n}"
        target = _ident(network.get("target"), f"{origin}, выход")
        pre: list[str] = []
        value = node_st(network.get("expr"), origin, pre)
        body.append(([f"(* Сеть {n} *)"] + pre + [f"{target} := {value};"], origin))
    builder = StBuilder()
    builder.add("PROGRAM FBD_Program")
    _variables(model, builder, extra)
    for lines, origin in body:
        for line in lines:
            builder.add(line, origin)
    builder.add("END_PROGRAM")
    return builder.text(), builder.origins


# ================================================================ SFC

QUALIFIERS = {"N", "S", "R", "P"}


def sfc_to_st(model: dict) -> tuple[str, dict[int, str]]:
    steps = model.get("steps") or []
    transitions = model.get("transitions") or []
    if not isinstance(steps, list) or not steps:
        raise ModelError("В схеме нет ни одного шага")
    if len(steps) > 100 or len(transitions) > 200:
        raise ModelError("Схема слишком большая")
    names: dict[str, str] = {}
    for step in steps:
        name = _ident(step.get("name"), "Шаг")
        if name.lower() in names:
            raise ModelError(f"Шаг {name} встречается дважды")
        names[name.lower()] = name
    initial = [s["name"] for s in steps if s.get("initial")]
    if len(initial) != 1:
        raise ModelError("Начальный шаг должен быть ровно один")

    extra = [("_sfc_started", "BOOL", "")]
    for step in steps:
        name = step["name"]
        extra += [(f"{name}_X", "BOOL", f"шаг {name}"), (f"{name}_T", "TIME", f"шаг {name}"),
                  (f"_{name}_X0", "BOOL", f"шаг {name}"), (f"_{name}_T0", "TIME", f"шаг {name}")]
        if any(a.get("qualifier") == "P" for a in step.get("actions") or []):
            extra.append((f"_{name}_P", "R_TRIG", f"шаг {name}"))

    builder = StBuilder()
    builder.add("PROGRAM SFC_Program")
    _variables(model, builder, extra)
    # Начальный шаг активен с первого цикла.
    builder.add("(* Начальный шаг *)")
    builder.add("IF NOT _sfc_started THEN", f"шаг {initial[0]}")
    builder.add(f"    {initial[0]}_X := TRUE; _{initial[0]}_T0 := NOW(); _sfc_started := TRUE;", f"шаг {initial[0]}")
    builder.add("END_IF")
    builder.add("(* Состояние шагов на начало цикла: переходы срабатывают не больше одного раза за цикл *)")
    for step in steps:
        builder.add(f"_{step['name']}_X0 := {step['name']}_X;", f"шаг {step['name']}")
    builder.add("(* Переходы *)")
    for n, tr in enumerate(transitions, 1):
        origin = f"переход {n}"
        source = names.get(str(tr.get("from", "")).lower())
        target = names.get(str(tr.get("to", "")).lower())
        if not source or not target:
            raise ModelError(f"{origin}: шаг «{tr.get('from')}» или «{tr.get('to')}» не найден")
        cond = _expression(tr.get("condition"), origin)
        builder.add(f"IF _{source}_X0 AND {source}_X AND ({cond}) THEN", origin)
        builder.add(f"    {source}_X := FALSE; {target}_X := TRUE; _{target}_T0 := NOW();", origin)
        builder.add("END_IF")
    builder.add("(* Время активности шагов *)")
    for step in steps:
        name = step["name"]
        builder.add(f"IF {name}_X THEN {name}_T := NOW() - _{name}_T0; ELSE {name}_T := T#0ms; END_IF", f"шаг {name}")
    builder.add("(* Действия *)")
    outputs: dict[str, list[str]] = {}
    for step in steps:
        name = step["name"]
        origin = f"шаг {name}"
        actions = step.get("actions") or []
        if any(a.get("qualifier") == "P" for a in actions):
            builder.add(f"_{name}_P(CLK := {name}_X);", origin)
        for action in actions:
            qualifier = str(action.get("qualifier", "N")).upper()
            if qualifier not in QUALIFIERS:
                raise ModelError(f"{origin}: неизвестный квалификатор действия {qualifier}")
            code = str(action.get("code") or "").strip()
            var = action.get("var")
            if code:
                guard = f"_{name}_P.Q" if qualifier == "P" else f"{name}_X"
                builder.add(f"IF {guard} THEN", origin)
                for code_line in code.splitlines():
                    builder.add(f"    {code_line}", origin)
                builder.add("END_IF", origin)
                continue
            var = _ident(var, f"{origin}, действие")
            if qualifier == "N":
                outputs.setdefault(var, []).append(f"{name}_X")
            elif qualifier in ("S", "R"):
                builder.add(f"IF {name}_X THEN {var} := {'TRUE' if qualifier == 'S' else 'FALSE'}; END_IF", origin)
            else:
                builder.add(f"IF _{name}_P.Q THEN {var} := TRUE; END_IF", origin)
    # Действие N: переменная истинна, пока активен хотя бы один из шагов с этим действием.
    for var, flags in outputs.items():
        builder.add(f"{var} := {' OR '.join(flags)};", f"действие {var}")
    builder.add("END_PROGRAM")
    return builder.text(), builder.origins


CONVERTERS = {"LD": ld_to_st, "FBD": fbd_to_st, "SFC": sfc_to_st}
