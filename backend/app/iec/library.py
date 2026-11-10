"""Standard IEC library interfaces."""
import re

STD_FUNCTIONS = {
    "ABS", "SQRT", "LN", "LOG", "EXP", "SIN", "COS", "TAN", "ASIN", "ACOS", "ATAN", "TRUNC", "MIN", "MAX",
    "LIMIT", "SEL", "MUX", "MOVE", "LEN", "CONCAT", "LEFT", "RIGHT", "MID", "NOW",
    "SHL", "SHR", "ROL", "ROR", "INSERT", "DELETE", "REPLACE", "FIND",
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
