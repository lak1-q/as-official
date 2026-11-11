"""Graph models lower directly to structured IR; ST fragments are parsed locally.

User-entered declarations, expressions and SFC action bodies use the ST parser. No
generated ST program is fed into the compiler.
"""
from functools import reduce
from . import runtime as rt
from .ast import Expression, SourceSpan
from .ir import Module, Statement, normalize
from .model import Pou, VarDecl, TypeSpec, ELEMENTARY
from .library import FB_MEMBERS
from .diagnostics import CompileError
from .st_compiler import Parser, tokenize, SOURCE_LIMIT
from .graphical import ModelError, _ident, _literal, MEMBER, MAX_ELEMENTS, FBD_OPS, CONTACTS, COILS, LD_BLOCKS
from .st_display import render


def e(kind, *ops):
    return Expression(kind, ops, SourceSpan(1, 1, 1, 2))


def var(name):
    parts = name.lower().split(".")
    result = e("var", parts[0], 1, 1)
    for part in parts[1:]:
        result = e("member", result, part, 1)
    return result


def lit(value, typ=None):
    return e("lit", value, typ or ("bool" if isinstance(value, bool) else "int"))


def binary(op, left, right):
    return e("bin", op, left, right)


def combine(op, values, default):
    return reduce(lambda a, b: binary(op, a, b), values) if values else lit(default)


def call(name, inputs=None):
    return e("call", name.lower(), [(p.lower() if p else None, v) for p, v in (inputs or [])], 1, [])


def expression(text, origin):
    text = str(text or "").strip()
    if not text:
        raise ModelError(f"{origin}: условие не задано")
    try:
        parser = Parser(tokenize(text))
        result = parser.parse_expression()
        if parser.tok.kind != "eof":
            raise ModelError(f"{origin}: лишнее в условии — «{parser.tok.text}»")
        return result
    except ModelError:
        raise
    except Exception as exc:
        if isinstance(exc, (RecursionError, ValueError, OverflowError)):
            raise ModelError(f"{origin}: слишком сложное выражение") from None
        if hasattr(exc, "message"):
            raise ModelError(f"{origin}: {exc.message}") from None
        raise


class Builder:
    def __init__(self, language, model):
        self.unit = Pou("PROGRAM", language + "_Program", 1)
        self.module = Module([self.unit], language=language)
        self.block_members = dict(FB_MEMBERS)
        self.block_outputs = dict(rt.FB_OUTPUTS)
        if language == "FBD":
            from .custom_blocks import parse_blocks
            units, descriptions = parse_blocks(model.get("functionBlocks", []))
            self.module.units.extend(units)
            for block in descriptions:
                self.block_members[block["name"]] = {port["name"].lower(): port["type"] for port in block["inputs"] + block["outputs"]}
                self.block_outputs[block["name"]] = tuple(port["name"].lower() for port in block["outputs"])
        self.declared = {}
        self.language = language
        if "declarations" in model:
            self.parse_declarations(model["declarations"])
            return
        items = model.get("variables") or []
        if not isinstance(items, list) or len(items) > MAX_ELEMENTS:
            raise ModelError("variables: нужен список переменных")
        for i, item in enumerate(items):
            name = _ident(item.get("name"), "Переменная")
            typ = str(item.get("type", "BOOL")).upper()
            if typ not in ELEMENTARY:
                raise ModelError(f"Переменная {name}: неизвестный тип {typ}")
            if name.lower() in self.declared:
                raise ModelError(f"Переменная {name} объявлена дважды")
            init = item.get("init")
            initial = expression(_literal(init, f"Начальное значение {name}"), name) if init not in (None, "") else None
            self.declare(name, typ, f"переменная {name}", str(item.get("id") or f"variables/{i}"), initial)

    def parse_declarations(self, source):
        try:
            if not isinstance(source, str) or len(source) > SOURCE_LIMIT:
                raise ModelError(f"Объявления {self.language} должны быть текстом до 30000 символов")
            parser = Parser(tokenize(source))
            if parser.is_kw("PROGRAM"):
                parser.next()
                self.unit.name = parser.expect_id("имя программы").value
            sections = 0
            while parser.tok.kind != "eof":
                if not parser.is_kw("VAR", "VAR_INPUT", "VAR_OUTPUT", "VAR_IN_OUT", "VAR_TEMP", "VAR_GLOBAL"):
                    raise parser.error("Ожидался раздел VAR … END_VAR")
                sections += 1
                for decl in parser.parse_var_section():
                    if decl.name in self.declared:
                        raise ModelError(f"Переменная {decl.display} объявлена дважды", decl.line, 1)
                    decl.origin, decl.element_id = f"объявления {self.language}", "declarations"
                    self.unit.vars.append(decl)
                    self.declared[decl.name] = decl.type.name
                parser.skip_semicolons()
            if not sections:
                raise ModelError("Добавьте раздел VAR … END_VAR", 1, 1)
            if len(self.unit.vars) > MAX_ELEMENTS:
                raise ModelError(f"Слишком много переменных {self.language}")
        except CompileError as exc:
            exc.where, exc.element_id = f"объявления {self.language}", "declarations"
            raise

    def declare(self, name, typ, origin="", element_id="", init=None):
        key = name.lower()
        if key in self.declared:
            if self.declared[key] != typ:
                raise ModelError(f"Имя {name} уже занято переменной типа {self.declared[key]}, а нужен {typ}")
            return
        spec = TypeSpec("elem" if typ in ELEMENTARY else "fb", typ)
        self.unit.vars.append(VarDecl(key, spec, init, "VAR", 1, name, origin=origin, element_id=element_id))
        self.declared[key] = typ

    def statement(self, kind, *ops, origin="", element_id=""):
        return Statement(kind, ops, SourceSpan(1, 1, 1, 2), origin, element_id)

    def assign(self, target, value, origin="", element_id=""):
        return self.statement("assign", var(target), value, origin=origin, element_id=element_id)

    def invoke(self, name, args, origin="", element_id=""):
        return self.statement("callstmt", call(name, args), origin=origin, element_id=element_id)

    def guard(self, condition, body, origin="", element_id="", otherwise=None):
        return self.statement("if", [(condition, body)], otherwise or [], origin=origin, element_id=element_id)

    def finish(self):
        render(self.module)
        if len(self.module.display_source) > SOURCE_LIMIT:
            raise ModelError("Схема порождает слишком большую программу")
        return self.module


def lower_ld(model):
    rungs = model.get("rungs") or []
    if not isinstance(rungs, list) or not rungs:
        raise ModelError("В схеме нет ни одной ступени")
    if len(rungs) > MAX_ELEMENTS:
        raise ModelError("Слишком много ступеней")
    b = Builder("LD", model)
    edges, count = 0, 0
    for n, rung in enumerate(rungs, 1):
        origin = f"ступень {n}"
        rid = str(rung.get("id") or f"rungs/{n - 1}")
        additional = rung.get("coils") or []
        if not isinstance(additional, list):
            raise ModelError(f"{origin}: выходы должны быть списком")
        outputs = [rung.get("coil") or {}] + additional
        if len(outputs) > 32:
            raise ModelError(f"{origin}: максимум 32 выхода")
        pre, terms = [], []
        blocks = rung.get("blocks") or []
        if len(blocks) > 50:
            raise ModelError(f"{origin}: слишком много элементов")
        for bi, block in enumerate(blocks):
            branches = []
            for ji, branch in enumerate(block or []):
                contacts = []
                for ci, contact in enumerate(branch or []):
                    count += 1
                    if count > MAX_ELEMENTS:
                        raise ModelError("Слишком много элементов LD")
                    name = contact.get("var")
                    if not isinstance(name, str) or not MEMBER.fullmatch(name):
                        raise ModelError(f"{origin}: у контакта не задана переменная")
                    kind = contact.get("kind", "no")
                    if kind not in CONTACTS:
                        raise ModelError(f"{origin}: неизвестный тип контакта {kind}")
                    value = var(name)
                    if kind in ("p", "n"):
                        edges += 1
                        edge = f"_edge{edges}"
                        eid = str(contact.get("id") or f"{rid}/blocks/{bi}/{ji}/{ci}")
                        b.declare(edge, "R_TRIG" if kind == "p" else "F_TRIG", origin, eid)
                        pre.append(b.invoke(edge, [("clk", value)], origin, eid))
                        value = var(edge + ".q")
                    elif kind == "nc":
                        value = e("un", "NOT", value)
                    contacts.append(value)
                if contacts:
                    branches.append(combine("AND", contacts, True))
            if branches:
                terms.append(combine("OR", branches, False))
        power = f"_ld_power_{n}"
        b.declare(power, "BOOL", origin, rid)
        b.unit.body.extend(pre)
        b.unit.body.append(b.assign(power, combine("AND", terms, True), origin, rid))
        for i, coil in enumerate(outputs):
            kind = coil.get("kind", "out")
            if kind not in COILS:
                raise ModelError(f"{origin}: неизвестный тип катушки {kind}")
            target = _ident(coil.get("var"), f"{origin}, катушка")
            eid = str(coil.get("id") or f"{rid}/outputs/{i}")
            value = var(power)
            if kind in ("out", "neg"):
                b.unit.body.append(b.assign(target, value if kind == "out" else e("un", "NOT", value), origin, eid))
            elif kind in ("set", "reset"):
                b.unit.body.append(b.guard(value, [b.assign(target, lit(kind == "set"), origin, eid)], origin, eid))
            else:
                typ = LD_BLOCKS[kind]
                b.declare(target, typ, origin, eid)
                pins = [p for p in FB_MEMBERS[typ] if p not in rt.FB_OUTPUTS[typ]]
                values = {str(k).lower(): v for k, v in (coil.get("inputs") or {}).items()}
                if set(values) - set(pins[1:]):
                    raise ModelError(f"{origin}: неизвестный или подключённый к цепи вход {typ}")
                args = [(pins[0], value)]
                for pin in pins[1:]:
                    fallback = (coil.get("pt") or "T#1s") if pin == "pt" else (coil.get("pv") or "10") if pin == "pv" else (coil.get("reset") or "FALSE") if pin == "r" else "FALSE"
                    args.append((pin, expression(values.get(pin) or fallback, f"{origin}, {pin.upper()}")))
                b.unit.body.append(b.invoke(target, args, origin, eid))
    return b.finish()


def lower_fbd(model):
    networks = model.get("networks") or []
    if not isinstance(networks, list) or not networks:
        raise ModelError("В схеме нет ни одной сети")
    if len(networks) > MAX_ELEMENTS:
        raise ModelError("Слишком много сетей FBD")
    b = Builder("FBD", model)
    indexed, targets = {}, set()
    for n, network in enumerate(networks, 1):
        key = str(network.get("id") or network.get("target", "")).lower()
        if key in indexed:
            raise ModelError("Для связей FBD у сетей должны быть уникальные имена выходов или id")
        target = _ident(network.get("target"), f"сеть {n}, выход")
        if target.lower() in targets:
            raise ModelError(f"сеть {n}: несколько сетей записывают {target}; используйте отдельные результаты")
        targets.add(target.lower())
        indexed[key] = (n, network)
    ordered, visiting, visited = [], set(), set()
    def dependencies(node, depth=0):
        if depth > 30 or not isinstance(node, dict):
            raise ModelError("Слишком глубокая или неверная схема FBD")
        if node.get("kind") == "ref":
            yield str(node.get("network", "")).lower()
        for child in node.get("args") or []:
            yield from dependencies(child, depth + 1)
        for child in (node.get("inputs") or {}).values():
            yield from dependencies(child, depth + 1)
    def visit(key):
        if key in visiting:
            raise ModelError("Циклическая связь FBD: используйте переменную состояния предыдущего цикла")
        if key in visited:
            return
        if key not in indexed:
            raise ModelError(f"Связанная сеть {key} не найдена")
        visiting.add(key)
        n, net = indexed[key]
        for dep in dependencies(net.get("expr")):
            visit(dep)
        visiting.remove(key)
        visited.add(key)
        ordered.append((key, n, net))
    for key in indexed:
        visit(key)
    instances, counter = set(), [0]
    def node_ir(node, origin, eid, pre, depth=0):
        counter[0] += 1
        if counter[0] > MAX_ELEMENTS or depth > 30:
            raise ModelError(f"{origin}: схема слишком большая")
        if not isinstance(node, dict):
            raise ModelError(f"{origin}: пустой вход блока")
        kind = node.get("kind")
        if kind == "ref":
            key = str(node.get("network", "")).lower()
            return var(indexed[key][1]["target"])
        if kind == "var":
            name = node.get("name")
            if not isinstance(name, str) or not MEMBER.fullmatch(name):
                raise ModelError(f"{origin}: у входа не выбрана переменная")
            return var(name)
        if kind == "const":
            return expression(_literal(node.get("value"), f"{origin}, константа"), origin)
        if kind == "op":
            op = str(node.get("op", "")).upper()
            if op not in FBD_OPS:
                raise ModelError(f"{origin}: неизвестный блок {op}")
            style, symbol, minimum = FBD_OPS[op]
            args = [node_ir(a, origin, f"{eid}/args/{i}", pre, depth + 1) for i, a in enumerate(node.get("args") or [])]
            fixed = style in ("binary", "unary") or op in ("SEL", "LIMIT", "MOVE", "ABS")
            if len(args) < minimum or fixed and len(args) != minimum:
                raise ModelError(f"{origin}: неверное число входов блока {op}")
            if style == "unary":
                return e("un", "NOT", args[0])
            if style in ("infix", "binary"):
                return combine(symbol, args, False)
            return call(symbol, [(None, a) for a in args])
        if kind == "fb":
            typ = str(node.get("type", "")).upper()
            if typ not in b.block_members:
                raise ModelError(f"{origin}: неизвестный функциональный блок {typ}")
            instance = _ident(node.get("instance"), f"{origin}, имя экземпляра {typ}")
            if instance.lower() in instances:
                raise ModelError(f"{origin}: экземпляр {instance} уже используется — у каждого блока своё имя")
            instances.add(instance.lower())
            b.declare(instance, typ, origin, eid)
            args = []
            for param, value in (node.get("inputs") or {}).items():
                key = str(param).lower()
                if key not in b.block_members[typ] or key in b.block_outputs[typ]:
                    raise ModelError(f"{origin}: у блока {typ} нет входа {param}")
                args.append((key, node_ir(value, origin, f"{eid}/inputs/{key}", pre, depth + 1)))
            pre.append(b.invoke(instance, args, origin, eid))
            out = str(node.get("output") or b.block_outputs[typ][0]).lower()
            if out not in b.block_outputs[typ]:
                raise ModelError(f"{origin}: у блока {typ} нет выхода {out.upper()}")
            return var(instance + "." + out)
        raise ModelError(f"{origin}: неизвестный элемент схемы")
    for key, n, net in ordered:
        origin, eid, pre = f"сеть {n}", str(net.get("id") or f"networks/{n - 1}"), []
        value = node_ir(net.get("expr"), origin, eid, pre)
        b.unit.body.extend(pre)
        b.unit.body.append(b.assign(net["target"], value, origin, eid))
    return b.finish()


def lower_sfc(model):
    steps, transitions = model.get("steps") or [], model.get("transitions") or []
    if not isinstance(steps, list) or not steps:
        raise ModelError("В схеме нет ни одного шага")
    if len(steps) > 100 or len(transitions) > 200:
        raise ModelError("Схема слишком большая")
    names = {}
    for step in steps:
        name = _ident(step.get("name"), "Шаг")
        if name.lower() in names:
            raise ModelError(f"Шаг {name} встречается дважды")
        names[name.lower()] = name
    initial = [s["name"] for s in steps if s.get("initial")]
    if len(initial) != 1:
        raise ModelError("Начальный шаг должен быть ровно один")
    b = Builder("SFC", model)
    b.declare("_sfc_started", "BOOL")
    for step in steps:
        name = step["name"]
        for suffix, typ in (("_X", "BOOL"), ("_T", "TIME")):
            b.declare(name + suffix, typ, f"шаг {name}")
        for suffix, typ in (("_X0", "BOOL"), ("_T0", "TIME"), ("_taken", "BOOL"), ("_entry", "BOOL")):
            b.declare("_" + name + suffix, typ, f"шаг {name}")
    name = initial[0]
    b.unit.body.append(b.guard(e("un", "NOT", var("_sfc_started")), [b.assign(name + "_X", lit(True)), b.assign("_" + name + "_T0", call("NOW"))], f"шаг {name}"))
    # Snapshot and update elapsed time before evaluating any transition.
    for i, step in enumerate(steps):
        name, origin = step["name"], f"шаг {step['name']}"
        eid = str(step.get("id") or f"steps/{i}")
        b.unit.body += [b.assign("_" + name + "_X0", var(name + "_X"), origin, eid), b.assign("_" + name + "_taken", lit(False), origin, eid), b.assign("_" + name + "_entry", binary("AND", var(name + "_X"), e("un", "NOT", var("_sfc_started"))), origin, eid)]
        b.unit.body.append(b.guard(var(name + "_X"), [b.assign(name + "_T", binary("-", call("NOW"), var("_" + name + "_T0")), origin, eid)], origin, eid, [b.assign(name + "_T", lit(0, "time"), origin, eid)]))
    b.unit.body.append(b.assign("_sfc_started", lit(True)))
    selected = []
    for i, tr in enumerate(transitions):
        origin = f"переход {i + 1}"
        eid = str(tr.get("id") or f"transitions/{i}")
        source, target = names.get(str(tr.get("from", "")).lower()), names.get(str(tr.get("to", "")).lower())
        if not source or not target:
            raise ModelError(f"{origin}: шаг «{tr.get('from')}» или «{tr.get('to')}» не найден")
        flag = f"_transition_{i}"
        b.declare(flag, "BOOL", origin, eid)
        cond = combine("AND", [var("_" + source + "_X0"), e("un", "NOT", var("_" + source + "_taken")), expression(tr.get("condition"), origin)], False)
        b.unit.body.append(b.assign(flag, cond, origin, eid))
        b.unit.body.append(b.guard(var(flag), [b.assign("_" + source + "_taken", lit(True), origin, eid)], origin, eid))
        selected.append((flag, source, target, origin, eid))
    # Apply selected transitions only after all conditions were evaluated.
    for flag, source, target, origin, eid in selected:
        b.unit.body.append(b.guard(var(flag), [b.assign(source + "_X", lit(False), origin, eid), b.assign(target + "_X", lit(True), origin, eid), b.assign("_" + target + "_T0", call("NOW"), origin, eid), b.assign("_" + target + "_entry", lit(True), origin, eid)], origin, eid))
    outputs = {}
    for i, step in enumerate(steps):
        name, origin, eid = step["name"], f"шаг {step['name']}", str(step.get("id") or f"steps/{i}")
        b.unit.body.append(b.guard(var(name + "_X"), [b.assign(name + "_T", binary("-", call("NOW"), var("_" + name + "_T0")), origin, eid)], origin, eid, [b.assign(name + "_T", lit(0, "time"), origin, eid)]))
        for ai, action in enumerate(step.get("actions") or []):
            q = str(action.get("qualifier", "N")).upper()
            if q not in ("N", "S", "R", "P"):
                raise ModelError(f"{origin}: неизвестный квалификатор действия {q}")
            aid = str(action.get("id") or f"{eid}/actions/{ai}")
            guard = var("_" + name + "_entry") if q == "P" else var(name + "_X")
            code = str(action.get("code") or "").strip()
            if code:
                if q in ("S", "R"):
                    raise ModelError(f"{origin}: квалификатор {q} требует переменную действия")
                try:
                    parser = Parser(tokenize(code))
                    children = []
                    while parser.tok.kind != "eof":
                        children.append(normalize(parser.parse_statement()))
                except CompileError as exc:
                    exc.where, exc.element_id = origin, aid
                    raise
                def locate(nodes):
                    for s in nodes:
                        s.origin, s.element_id = origin, aid
                        for value in s.operands:
                            if isinstance(value, list):
                                for v in value:
                                    if isinstance(v, Statement):
                                        locate([v])
                                    elif isinstance(v, tuple) and len(v) == 2 and isinstance(v[1], list):
                                        locate(v[1])
                locate(children)
                b.unit.body.append(b.guard(guard, children, origin, aid))
            else:
                target = _ident(action.get("var"), f"{origin}, действие")
                if q == "N":
                    outputs.setdefault(target, []).append(var(name + "_X"))
                else:
                    b.unit.body.append(b.guard(guard, [b.assign(target, lit(q != "R"), origin, aid)], origin, aid))
    for target, flags in outputs.items():
        b.unit.body.append(b.assign(target, combine("OR", flags, False), f"действие {target}"))
    return b.finish()


def lower_graphical(language, model):
    validate_shape(language, model)
    if model.get("version", 1) != 1:
        raise ModelError("Неподдерживаемая версия модели схемы")
    return {"LD": lower_ld, "FBD": lower_fbd, "SFC": lower_sfc}[language](model)


def validate_shape(language, model):
    """Reject malformed editor JSON before traversing its language structure."""
    def mapping(value):
        if not isinstance(value, dict):
            raise ModelError("Элемент схемы должен быть объектом")
        return value

    def sequence(value):
        if not isinstance(value, list):
            raise ModelError("Элементы схемы должны быть списком")
        return value

    mapping(model)
    for item in sequence(model.get("variables") or []):
        mapping(item)
    if language == "LD":
        for rung in sequence(model.get("rungs") or []):
            mapping(rung)
            mapping(rung.get("coil") or {})
            for coil in [rung.get("coil") or {}] + sequence(rung.get("coils") or []):
                mapping(coil)
                mapping(coil.get("inputs") or {})
            for block in sequence(rung.get("blocks") or []):
                for branch in sequence(block):
                    for contact in sequence(branch):
                        mapping(contact)
    elif language == "FBD":
        count = [0]
        def node(value, depth=0):
            mapping(value)
            count[0] += 1
            if depth > 30 or count[0] > MAX_ELEMENTS:
                raise ModelError("Схема FBD слишком большая или глубокая")
            for child in sequence(value.get("args") or []):
                node(child, depth + 1)
            for child in mapping(value.get("inputs") or {}).values():
                node(child, depth + 1)
        for net in sequence(model.get("networks") or []):
            mapping(net)
            node(net.get("expr"))
    else:
        for step in sequence(model.get("steps") or []):
            mapping(step)
            for action in sequence(step.get("actions") or []):
                mapping(action)
        for transition in sequence(model.get("transitions") or []):
            mapping(transition)
