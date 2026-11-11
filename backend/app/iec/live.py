"""Compile once; communicate with the isolated, stateful PLC worker per scan."""
from .compiler import emit_python
from .simulate import RUNTIME_SOURCE, MAX_COLUMNS, build_schedule

WORKER = '''import os, sys, json, traceback
if os.name == "posix":
    import resource
    resource.setrlimit(resource.RLIMIT_AS, (268435456, 268435456))
    resource.setrlimit(resource.RLIMIT_FSIZE, (1048576, 1048576))
    resource.setrlimit(resource.RLIMIT_NPROC, (64, 64))
    resource.setrlimit(resource.RLIMIT_NOFILE, (64, 64))
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import iec_runtime as rt
import program
SCHEDULE = {schedule!r}
LINE_MAP = {line_map!r}
cycle = 0
def reset():
    global p, context, cycle
    context = rt.ExecutionContext()
    context.begin_scan(0)
    p = program.P_{program}(context)
    cycle = 0
def failure(exc):
    line = 0
    for frame in traceback.extract_tb(exc.__traceback__):
        if frame.filename.endswith("program.py"):
            line = LINE_MAP.get(frame.lineno, line)
    return {{"cycle": cycle, "line": line, "message": str(exc) if isinstance(exc, rt.IecError) else type(exc).__name__ + ": " + str(exc)}}
def display(get, kind):
    value = rt.format_value(get(), kind)
    return value[:256] if isinstance(value, str) else value
for raw in sys.stdin:
    try:
        message = json.loads(raw)
        if message["command"] == "reset":
            reset()
            reply = {{}}
        else:
            context.begin_scan(cycle * {cycle_ms})
            for name, value in SCHEDULE.get(str(cycle), []) + message.get("writes", []):
                setattr(p, "v_" + name, value)
            p.scan()
            row = [cycle, rt.format_time(rt.NOW_MS)] + [display(get, kind) for get, kind in [{columns}]]
            cycle += 1
            reply = {{"row": row}}
    except Exception as exc:
        reply = {{"error": failure(exc)}}
    sys.stdout.write(json.dumps(reply, ensure_ascii=False) + "\\n")
    sys.stdout.flush()
'''


def prepare_live(module, cycle_ms, inputs):
    compiled = emit_python(module)
    # Schedules are optional, with no relationship to the lifetime of a session.
    schedule = build_schedule(compiled, inputs, 2_147_483_647)
    columns = ", ".join(f"(lambda: {c.expr}, {c.type!r})" for c in compiled.columns[:MAX_COLUMNS])
    worker = WORKER.format(schedule=schedule, line_map=compiled.line_map, program=compiled.program,
                           cycle_ms=cycle_ms, columns=columns)
    files = {"main.py": worker, "program.py": compiled.code, "iec_runtime.py": RUNTIME_SOURCE}
    return compiled, files


def parse_writes(compiled, writes):
    return build_schedule(compiled, [{**item, "cycle": 0} for item in writes], 1).get("0", [])
