import asyncio
import re
import sys
from pathlib import Path

import httpx
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from neuroroute.components import tools  # noqa: F401,E402
from neuroroute.components.base import REGISTRY, ExecContext  # noqa: E402
from neuroroute.runtime.sandbox import run_program, safe_eval_expr  # noqa: E402
from neuroroute.types import InferenceRequest, NodeSpec  # noqa: E402


def call(component, query):
    node = NodeSpec(id="n1", kind="tool", component=component)
    ctx = ExecContext(request=InferenceRequest(query=query), profile=None)
    return asyncio.run(REGISTRY[component](node, ctx))


# ------------------------------------------------------------------ sandbox
def test_sandbox_ok():
    assert run_program("import math\nanswer = math.sqrt(16) + 2") == (True, "6.0")
    assert run_program("print('hi')\nanswer = sum(i for i in range(5))") == (True, "10")


@pytest.mark.parametrize("code", [
    "__import__('os').system('echo hi')\nanswer=1",
    "import os\nanswer=1",
    "open('x.txt').read()\nanswer=1",
    "answer = (1).__class__",
    "answer = ().__class__.__bases__",
    "exec('answer=1')",
    "eval('1+1')\nanswer=1",
])
def test_sandbox_rejects(code):
    ok, err = run_program(code)
    assert not ok and err


def test_sandbox_timeout():
    ok, err = run_program("while True:\n    pass\nanswer=1")
    assert not ok and "timeout" in err


def test_sandbox_missing_answer():
    ok, _ = run_program("x = 1")
    assert not ok


def test_safe_eval():
    assert safe_eval_expr("2+3*4") == 14
    assert safe_eval_expr("2^10") == 1024
    assert safe_eval_expr("sqrt(144)") == 12
    assert safe_eval_expr("-(3-5)/2") == 1
    for bad in ["__import__('os')", "a+1", "(1).real", "9**9**9"]:
        with pytest.raises(Exception):
            safe_eval_expr(bad)


# --------------------------------------------------------------- calculator
@pytest.mark.parametrize("q,exp", [
    ("what is 23*(4+5)", "207"),
    ("What is 17% of 340?", "57.8"),
    ("sqrt(144)", "12"),
    ("what is 2^10", "1024"),
    ("calculate 1,200 / 8", "150"),
])
def test_calculator(q, exp):
    r = call("tool.calculator", q)
    assert r.ok and r.output == exp, (r.output, r.error)


def test_calculator_none():
    assert not call("tool.calculator", "tell me a story").ok


# ------------------------------------------------------------- unit_convert
@pytest.mark.parametrize("q,val", [
    ("convert 5 km to miles", 3.10686),
    ("100 celsius to fahrenheit", 212),
    ("How many cups in 2 liters?", None),
    ("10 lbs to kg", 4.53592),
    ("72 km/h to m/s", 20),
    ("2 GB to MB", 2000),
    ("what is 3 feet in inches", 36),
])
def test_unit_convert(q, val):
    r = call("tool.unit_convert", q)
    if val is None:
        return
    assert r.ok, r.error
    assert abs(r.meta["value"] - val) < 1e-3 * max(1, abs(val))


def test_unit_convert_fail():
    assert not call("tool.unit_convert", "hello world").ok
    assert not call("tool.unit_convert", "5 kg to km").ok


# ----------------------------------------------------------------- datetime
def test_datetime_basic():
    r = call("tool.datetime", "what is today's date?")
    assert r.ok and re.search(r"\d{4}-\d{2}-\d{2}", r.output) and "Timezone" in r.output


def test_datetime_between():
    r = call("tool.datetime", "how many days between 2024-01-01 and 2024-03-01?")
    assert r.meta["days"] == 60
    r = call("tool.datetime", "days between 1 January 2025 and March 1, 2025")
    assert r.meta["days"] == 59


def test_datetime_until():
    r = call("tool.datetime", "days until tomorrow")
    assert r.meta["days"] == 1


# --------------------------------------------------------- python_math (LLM)
def _ollama_up():
    try:
        return httpx.get("http://localhost:11434/api/tags", timeout=2).status_code == 200
    except Exception:
        return False


@pytest.mark.skipif(not _ollama_up(), reason="Ollama unreachable")
def test_python_math_ollama():
    r = call("tool.python_math", "Tom has 3 boxes with 12 apples each. He gives away 5 apples. How many apples are left?")
    assert r.meta.get("code") is not None
    if r.ok:
        assert r.output
