"""Shared frontend -> typed structured IR -> backend pipeline."""
from .diagnostics import CompileError
from .artifact import describe
from .semantic import analyze


def validate(module):
    try:
        return _validate(module)
    except RecursionError:
        raise CompileError("Слишком глубокая вложенность программы") from None


def _validate(module):
    names = [u.name.upper() for u in module.units]
    if len(names) != len(set(names)):
        raise CompileError("Имена программ, функций и блоков должны быть разными")
    programs = [u for u in module.units if u.kind == "PROGRAM"]
    if len(programs) != 1:
        raise CompileError("Программа должна быть одна", programs[-1].line if programs else 1)
    analyze(module.units)
    return module


def metadata(module):
    result = describe(module.units)
    result.enum_literals = module.enum_literals
    return result


def emit_python(module):
    from .python_backend import Generator
    validate(module)
    result = Generator(module.units).generate()
    result.enum_literals = module.enum_literals
    if len(result.code) > 2_000_000:
        raise CompileError("Сгенерированная программа слишком большая")
    compile(result.code, "program.py", "exec")
    return result


def prepare(language, source=None, model=None):
    try:
        if language in ("LD", "FBD", "SFC"):
            from .graphical_ir import lower_graphical
            if not model:
                raise CompileError("Схема пуста")
            return lower_graphical(language, model)
        from .st_compiler import parse_st
        if not (source or "").strip():
            raise CompileError("Напишите программу")
        return parse_st(source, language == "IL")
    except RecursionError:
        raise CompileError("Слишком глубокая вложенность программы") from None
    except (ValueError, OverflowError):
        raise CompileError("Неверный или слишком большой числовой литерал") from None
