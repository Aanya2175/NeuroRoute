"""Safe execution of small model-written Python programs + AST-only arithmetic."""
from __future__ import annotations

import ast
import math
import operator
import subprocess
import sys

ALLOWED_IMPORTS = {"math", "fractions", "decimal", "datetime", "statistics", "itertools"}
BANNED_NAMES = {
    "open", "exec", "eval", "compile", "__import__", "input", "breakpoint", "globals",
    "locals", "vars", "getattr", "setattr", "delattr", "memoryview", "exit", "quit",
    "help", "dir", "type", "super", "classmethod", "staticmethod", "property",
}
TIMEOUT_S = 4.0
MAX_OUT = 2000

_ALLOWED_NODES = (
    ast.Module, ast.Expr, ast.Assign, ast.AugAssign, ast.AnnAssign, ast.For, ast.While,
    ast.If, ast.IfExp, ast.Break, ast.Continue, ast.Pass, ast.Return, ast.FunctionDef,
    ast.arguments, ast.arg, ast.Lambda, ast.Call, ast.keyword, ast.Name, ast.Load, ast.Store,
    ast.Constant, ast.BinOp, ast.UnaryOp, ast.BoolOp, ast.Compare, ast.operator, ast.unaryop,
    ast.boolop, ast.cmpop, ast.Tuple, ast.List, ast.Set, ast.Dict, ast.Subscript, ast.Slice,
    ast.ListComp, ast.SetComp, ast.DictComp, ast.GeneratorExp, ast.comprehension,
    ast.Attribute, ast.Import, ast.ImportFrom, ast.alias, ast.JoinedStr, ast.FormattedValue,
    ast.Starred, ast.Assert,
)


class SandboxError(Exception):
    pass


def validate(code: str) -> None:
    try:
        tree = ast.parse(code)
    except SyntaxError as e:
        raise SandboxError(f"SyntaxError: {e}")
    for node in ast.walk(tree):
        if not isinstance(node, _ALLOWED_NODES):
            raise SandboxError(f"disallowed syntax: {type(node).__name__}")
        if isinstance(node, ast.Import):
            for a in node.names:
                if a.name.split(".")[0] not in ALLOWED_IMPORTS or "." in a.name:
                    raise SandboxError(f"import not allowed: {a.name}")
        elif isinstance(node, ast.ImportFrom):
            if node.level or (node.module or "") not in ALLOWED_IMPORTS:
                raise SandboxError(f"import not allowed: {node.module}")
        elif isinstance(node, ast.Attribute):
            if node.attr.startswith("_"):
                raise SandboxError(f"attribute not allowed: {node.attr}")
        elif isinstance(node, ast.Name):
            if node.id in BANNED_NAMES or (node.id.startswith("__") and node.id != "__name__"):
                raise SandboxError(f"name not allowed: {node.id}")
        elif isinstance(node, ast.Constant) and isinstance(node.value, str):
            if "__" in node.value:
                raise SandboxError("dunder strings not allowed")


_RUNNER = r"""
import sys
src = sys.stdin.read()
g = {"__name__": "__sandbox__"}
exec(compile(src, "<program>", "exec"), g)
if "answer" not in g:
    sys.stderr.write("program did not set `answer`")
    sys.exit(3)
sys.stdout.write("\n@@ANSWER@@" + str(g["answer"]))
"""


def run_program(code: str) -> tuple[bool, str]:
    """Validate then run `code` in an isolated subprocess. Returns (ok, answer_or_error)."""
    try:
        validate(code)
    except SandboxError as e:
        return False, str(e)
    try:
        p = subprocess.run([sys.executable, "-I", "-c", _RUNNER], input=code, capture_output=True,
                           text=True, timeout=TIMEOUT_S)
    except subprocess.TimeoutExpired:
        return False, f"timeout after {TIMEOUT_S:.0f}s"
    except Exception as e:
        return False, f"{type(e).__name__}: {e}"
    if p.returncode != 0:
        err = (p.stderr or "").strip().splitlines()
        return False, (err[-1] if err else f"exit code {p.returncode}")[:300]
    return True, p.stdout.rsplit("@@ANSWER@@", 1)[-1].strip()[:MAX_OUT]


# ---------------------------------------------------------------- pure arithmetic
_BIN = {ast.Add: operator.add, ast.Sub: operator.sub, ast.Mult: operator.mul,
        ast.Div: operator.truediv, ast.FloorDiv: operator.floordiv, ast.Mod: operator.mod,
        ast.Pow: operator.pow}
_UN = {ast.UAdd: operator.pos, ast.USub: operator.neg}
_FUNCS = {"sqrt": math.sqrt, "abs": abs, "round": round, "sin": math.sin, "cos": math.cos,
          "tan": math.tan, "log": math.log, "log10": math.log10, "log2": math.log2,
          "exp": math.exp, "floor": math.floor, "ceil": math.ceil, "min": min, "max": max}
_CONSTS = {"pi": math.pi, "e": math.e}


def safe_eval_expr(expr: str) -> float:
    """Evaluate a pure arithmetic expression via AST (no names except known funcs/consts)."""
    tree = ast.parse(expr.strip().replace("^", "**"), mode="eval")

    def ev(n):
        if isinstance(n, ast.Expression):
            return ev(n.body)
        if isinstance(n, ast.Constant) and isinstance(n.value, (int, float)) and not isinstance(n.value, bool):
            return n.value
        if isinstance(n, ast.BinOp) and type(n.op) in _BIN:
            l, r = ev(n.left), ev(n.right)
            if isinstance(n.op, ast.Pow) and (abs(r) > 1000 or abs(l) > 1e12):
                raise ValueError("exponent too large")
            return _BIN[type(n.op)](l, r)
        if isinstance(n, ast.UnaryOp) and type(n.op) in _UN:
            return _UN[type(n.op)](ev(n.operand))
        if isinstance(n, ast.Name) and n.id in _CONSTS:
            return _CONSTS[n.id]
        if (isinstance(n, ast.Call) and isinstance(n.func, ast.Name) and n.func.id in _FUNCS
                and not n.keywords):
            return _FUNCS[n.func.id](*[ev(a) for a in n.args])
        raise ValueError(f"unsupported expression element: {type(n).__name__}")

    return float(ev(tree))
