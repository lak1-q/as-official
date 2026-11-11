"""User-defined FBD blocks use the existing ST parser and semantic analyzer."""
from . import runtime as rt
from .diagnostics import CompileError
from .graphical import FBD_OPS
from .ir import Statement, normalize
from .library import STD_FUNCTIONS
from .model import ELEMENTARY
from .st_compiler import Parser, SOURCE_LIMIT, tokenize
from .st_display import expression


def parse_blocks(definitions):
    if not isinstance(definitions, list) or len(definitions) > 20:
        raise CompileError("Допустимо до 20 пользовательских блоков")
    units, descriptions, names, total = [], [], set(), 0
    for index, item in enumerate(definitions):
        try:
            source = item.get("source") if isinstance(item, dict) else None
            if not isinstance(source, str):
                raise CompileError("Исходник блока должен быть текстом ST")
            total += len(source)
            if total > SOURCE_LIMIT:
                raise CompileError("Суммарный исходник блоков — до 30000 символов")
            parser = Parser(tokenize(source))
            if not parser.is_kw("FUNCTION_BLOCK"):
                raise parser.error("Нужен блок FUNCTION_BLOCK … END_FUNCTION_BLOCK")
            unit = parser.parse_pou(False)
            parser.skip_semicolons()
            if parser.tok.kind != "eof":
                raise parser.error("В одном исходнике должен быть ровно один FUNCTION_BLOCK")
            name = unit.name.upper()
            unit.origin, unit.element_id = f"блок {name}", f"functionBlocks/{index}"
            if name in names or name in ELEMENTARY or name in rt.STANDARD_FBS or name in FBD_OPS or name in STD_FUNCTIONS:
                raise CompileError(f"Имя блока {name} уже занято", 1, 1)
            names.add(name)
            ports = {"inputs": [], "outputs": []}
            for decl in unit.vars:
                decl.origin, decl.element_id = f"блок {name}", f"functionBlocks/{index}"
                if decl.section == "VAR_IN_OUT":
                    raise CompileError("В FBD-блоке используйте VAR_INPUT и VAR_OUTPUT вместо VAR_IN_OUT", decl.line, 1)
                section = "inputs" if decl.section == "VAR_INPUT" else "outputs" if decl.section == "VAR_OUTPUT" else None
                if section:
                    if decl.type.kind != "elem":
                        raise CompileError("Порты FBD-блока должны иметь простой IEC-тип", decl.line, 1)
                    port = {"name": decl.display or decl.name, "type": decl.type.label()}
                    if decl.init is not None:
                        port["init"] = expression(decl.init)
                        port["defaultExpression"] = decl.init[0] != "lit" and not (decl.init[0] == "un" and decl.init[1] == "-" and decl.init[2][0] == "lit")
                    ports[section].append(port)
            if not ports["outputs"]:
                raise CompileError("Добавьте хотя бы один VAR_OUTPUT", 1, 1)
            unit.body = normalize(unit.body)

            def mark(value):
                if isinstance(value, Statement):
                    value.origin, value.element_id = f"блок {name}", f"functionBlocks/{index}"
                    mark(value.operands)
                elif isinstance(value, (list, tuple)):
                    for child in value:
                        mark(child)
            mark(unit.body)
            units.append(unit)
            descriptions.append({"name": name, "source": source, **ports})
        except CompileError as exc:
            exc.where, exc.element_id = f"пользовательский блок {index + 1}", f"functionBlocks/{index}"
            raise
        except (RecursionError, ValueError, OverflowError):
            error = CompileError("Слишком сложный исходник или неверный числовой литерал блока")
            error.where, error.element_id = f"пользовательский блок {index + 1}", f"functionBlocks/{index}"
            raise error from None
    return units, descriptions
