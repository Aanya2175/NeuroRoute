"""Tool components: program-aided math, calculator, datetime, unit conversion."""
from __future__ import annotations

import re
import time
from datetime import date, datetime

from ..runtime.providers import chat, resolve
from ..runtime.sandbox import run_program, safe_eval_expr
from ..types import NodeResult, NodeSpec
from .base import ExecContext, register


def _res(node: NodeSpec, **kw) -> NodeResult:
    return NodeResult(node_id=node.id, component=node.component, kind=node.kind, **kw)


def _fmt(x: float) -> str:
    if abs(x - round(x)) < 1e-9 and abs(x) < 1e15:
        return str(int(round(x)))
    return f"{x:.10g}"


# ------------------------------------------------------------------ python_math
_PM_SYSTEM = ("You solve math word problems by writing a short Python program. Output ONLY one "
              "```python code block. Compute step by step with variables. The program must assign "
              "the final numeric result to a variable named `answer`. You may only import math, "
              "fractions, decimal, datetime, statistics, itertools. Do not print or read input.")


def extract_code(text: str) -> str:
    m = re.findall(r"```(?:python|py)?\s*\n(.*?)```", text, re.S | re.I)
    if m:
        return m[0].strip()
    m = re.search(r"```(?:python|py)?\s*\n(.*)", text, re.S | re.I)  # unterminated fence
    return (m.group(1) if m else text).strip()


@register("tool.python_math", description="Program-aided reasoning: LLM writes Python, sandbox runs it",
          nominal_ms=3000)
async def python_math(node: NodeSpec, ctx: ExecContext) -> NodeResult:
    tier = node.params.get("tier", "medium")
    spec = resolve(tier) or resolve("small")
    if spec is None:
        return _res(node, ok=False, error="no LLM available for python_math")
    msgs = [{"role": "system", "content": _PM_SYSTEM},
            {"role": "user", "content": ctx.request.query}]
    tin = tout = 0
    cost = lat = 0.0
    code, err, retries = "", "", 0
    for attempt in range(2):
        r = await chat(spec, msgs, max_tokens=int(node.params.get("max_tokens", 600)), temperature=0.0)
        tin += r.tokens_in
        tout += r.tokens_out
        cost += r.cost_usd
        lat += r.latency_ms
        code = extract_code(r.text)
        t_exec = time.perf_counter()
        ok, out = await _run_async(code)
        lat += (time.perf_counter() - t_exec) * 1000   # model time (queueing excluded) + sandbox time
        if ok:
            return _res(node, output=out, tokens_in=tin, tokens_out=tout, cost_usd=cost, latency_ms=lat,
                        model=spec.model, provider=spec.provider,
                        meta={"code": code, "retries": retries})
        err = out
        retries += 1
        msgs = msgs + [{"role": "assistant", "content": r.text},
                       {"role": "user", "content": f"That program failed with: {err}\n"
                        "Fix it and output only the corrected ```python block."}]
    return _res(node, ok=False, error=f"program failed: {err}", output="", tokens_in=tin,
                tokens_out=tout, cost_usd=cost, latency_ms=lat, model=spec.model, provider=spec.provider,
                meta={"code": code, "retries": retries})


async def _run_async(code: str):
    import asyncio
    return await asyncio.to_thread(run_program, code)


# -------------------------------------------------------------------- calculator
_NUM = r"\d[\d,]*(?:\.\d+)?|\.\d+"


def extract_expression(q: str) -> str | None:
    s = q.strip().rstrip("?.! ")
    m = re.search(rf"(-?(?:{_NUM}))\s*%\s*of\s*(-?(?:{_NUM}))", s, re.I)
    if m:
        return f"({m.group(1).replace(',', '')})/100*({m.group(2).replace(',', '')})"
    m = re.search(rf"(?:square root|sqrt)\s*(?:of)?\s*\(?\s*({_NUM})\s*\)?", s, re.I)
    if m:
        return f"sqrt({m.group(1).replace(',', '')})"
    s = re.sub(r"(?<=\d),(?=\d{3}\b)", "", s)
    s = re.sub(r"(\d)\s*[x×]\s*(?=[\d(])", r"\1*", s)
    s = s.replace("×", "*").replace("÷", "/").replace("−", "-")
    s = re.sub(r"\bto the power of\b", "^", s, flags=re.I)
    s = re.sub(r"\b(plus)\b", "+", s, flags=re.I)
    s = re.sub(r"\b(minus)\b", "-", s, flags=re.I)
    s = re.sub(r"\b(times|multiplied by)\b", "*", s, flags=re.I)
    s = re.sub(r"\b(divided by|over)\b", "/", s, flags=re.I)
    cands = re.findall(r"(?:sqrt|abs|log10|log2|log|exp|sin|cos|tan|floor|ceil|round)?\s*"
                       r"[\d.(][\d\s.+\-*/%^()]*(?:\)|\d|\.)", s)
    cands = [c.strip() for c in cands if re.search(r"\d", c) and re.search(r"[+\-*/^%]|sqrt|\(", c)]
    cands = [c for c in cands if c.count("(") == c.count(")")] or cands
    if not cands:
        return None
    return max(cands, key=len).replace("%", "/100") if "%" in max(cands, key=len) else max(cands, key=len)


@register("tool.calculator", description="Regex-extract and safely evaluate an arithmetic expression",
          nominal_ms=1)
async def calculator(node: NodeSpec, ctx: ExecContext) -> NodeResult:
    t0 = time.perf_counter()
    expr = extract_expression(ctx.request.query)
    if not expr:
        return _res(node, ok=False, error="no arithmetic expression found")
    try:
        val = safe_eval_expr(expr)
    except Exception as e:
        return _res(node, ok=False, error=f"could not evaluate '{expr}': {e}")
    return _res(node, output=_fmt(val), latency_ms=(time.perf_counter() - t0) * 1000,
                meta={"expression": expr})


# ---------------------------------------------------------------------- datetime
_MONTHS = {m: i + 1 for i, m in enumerate(
    ["january", "february", "march", "april", "may", "june", "july", "august", "september",
     "october", "november", "december"])}
_MONTHS.update({k[:3]: v for k, v in list(_MONTHS.items())})
_MONTHS["sept"] = 9


def parse_date(s: str, today: date | None = None) -> date | None:
    s = s.strip().strip(".,?").lower()
    today = today or date.today()
    if s == "today":
        return today
    if s == "tomorrow":
        return date.fromordinal(today.toordinal() + 1)
    if s == "yesterday":
        return date.fromordinal(today.toordinal() - 1)
    m = re.fullmatch(r"(\d{4})[-/](\d{1,2})[-/](\d{1,2})", s)
    try:
        if m:
            return date(int(m[1]), int(m[2]), int(m[3]))
        m = re.fullmatch(r"(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})", s)  # day-first
        if m:
            return date(int(m[3]), int(m[2]), int(m[1]))
        s2 = re.sub(r"(\d)(st|nd|rd|th)\b", r"\1", s).replace(",", " ")
        m = re.fullmatch(r"(\d{1,2})\s+([a-z]+)(?:\s+(\d{4}))?", s2)
        if m and m[2] in _MONTHS:
            return _roll(int(m[3]) if m[3] else None, _MONTHS[m[2]], int(m[1]), today)
        m = re.fullmatch(r"([a-z]+)\s+(\d{1,2})(?:\s+(\d{4}))?", s2)
        if m and m[1] in _MONTHS:
            return _roll(int(m[3]) if m[3] else None, _MONTHS[m[1]], int(m[2]), today)
    except ValueError:
        return None
    return None


def _roll(year, month, day, today):
    if year is not None:
        return date(year, month, day)
    d = date(today.year, month, day)
    return d if d >= today else date(today.year + 1, month, day)


_DATE_TOKEN = (r"(?:today|tomorrow|yesterday|\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{4}|"
               r"\d{1,2}(?:st|nd|rd|th)?\s+[a-z]+(?:,?\s+\d{4})?|[a-z]+\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s+\d{4})?)")


@register("tool.datetime", description="Current date/time info and day-count arithmetic", nominal_ms=1)
async def datetime_tool(node: NodeSpec, ctx: ExecContext) -> NodeResult:
    q = ctx.request.query
    now = datetime.now().astimezone()
    today = now.date()
    info = (f"Date: {today.isoformat()} ({now.strftime('%A')}). Time: {now.strftime('%H:%M:%S')}. "
            f"Timezone: {now.tzname()} (UTC{now.strftime('%z')[:3]}:{now.strftime('%z')[3:]}).")
    extra = ""
    meta: dict = {"iso_date": today.isoformat(), "weekday": now.strftime("%A")}
    m = re.search(rf"days?\s+between\s+({_DATE_TOKEN})\s+and\s+({_DATE_TOKEN})", q, re.I)
    if m:
        a, b = parse_date(m[1], today), parse_date(m[2], today)
        if a and b:
            n = (b - a).days
            extra = f" Days between {a.isoformat()} and {b.isoformat()}: {abs(n)}."
            meta["days"] = abs(n)
    else:
        m = re.search(rf"days?\s+(?:until|till|to|before|from)\s+({_DATE_TOKEN})", q, re.I)
        if m:
            d = parse_date(m[1], today)
            if d:
                n = (d - today).days
                extra = f" Days until {d.isoformat()}: {n}." if n >= 0 else \
                    f" {d.isoformat()} was {-n} days ago."
                meta["days"] = n
    return _res(node, output=info + extra, meta=meta)


# ------------------------------------------------------------------ unit_convert
_LEN = {"mm": .001, "millimeter": .001, "millimeters": .001, "cm": .01, "centimeter": .01,
        "centimeters": .01, "m": 1, "meter": 1, "meters": 1, "metre": 1, "metres": 1,
        "km": 1000, "kilometer": 1000, "kilometers": 1000, "kilometre": 1000, "kilometres": 1000,
        "in": .0254, "inch": .0254, "inches": .0254, "ft": .3048, "foot": .3048, "feet": .3048,
        "yd": .9144, "yard": .9144, "yards": .9144, "mi": 1609.344, "mile": 1609.344,
        "miles": 1609.344}
_MASS = {"mg": 1e-6, "g": .001, "gram": .001, "grams": .001, "kg": 1, "kilogram": 1,
         "kilograms": 1, "kilo": 1, "kilos": 1, "t": 1000, "tonne": 1000, "tonnes": 1000,
         "oz": .028349523125, "ounce": .028349523125, "ounces": .028349523125,
         "lb": .45359237, "lbs": .45359237, "pound": .45359237, "pounds": .45359237}
_VOL = {"ml": .001, "milliliter": .001, "milliliters": .001, "l": 1, "liter": 1, "liters": 1,
        "litre": 1, "litres": 1, "gal": 3.785411784, "gallon": 3.785411784, "gallons": 3.785411784,
        "qt": .946352946, "quart": .946352946, "quarts": .946352946, "pint": .473176473,
        "pints": .473176473, "cup": .2365882365, "cups": .2365882365, "floz": .0295735295625,
        "tbsp": .01478676478125, "tsp": .00492892159375}
_SPEED = {"m/s": 1, "mps": 1, "km/h": 1 / 3.6, "kmh": 1 / 3.6, "kph": 1 / 3.6, "mph": .44704,
          "knot": .514444, "knots": .514444, "kn": .514444, "ft/s": .3048}
_DATA = {"b": 1, "byte": 1, "bytes": 1, "kb": 1000, "mb": 1000**2, "gb": 1000**3, "tb": 1000**4,
         "pb": 1000**5, "kib": 1024, "mib": 1024**2, "gib": 1024**3, "tib": 1024**4,
         "bit": .125, "bits": .125, "kbit": 125, "mbit": 125000, "gbit": 125e6}
_TEMP = {"c", "celsius", "f", "fahrenheit", "k", "kelvin"}
_TABLES = {"length": _LEN, "mass": _MASS, "volume": _VOL, "speed": _SPEED, "data": _DATA}


def _norm_unit(u: str) -> str:
    u = u.strip().lower().replace("°", "").replace("degrees", "").replace("degree", "").strip()
    u = re.sub(r"^(square|sq)\s+", "", u)
    return {"fl oz": "floz", "kilometers per hour": "km/h", "kilometres per hour": "km/h",
            "miles per hour": "mph", "meters per second": "m/s", "metres per second": "m/s"}.get(u, u)


def _to_c(v, u):
    return {"c": v, "celsius": v, "f": (v - 32) * 5 / 9, "fahrenheit": (v - 32) * 5 / 9,
            "k": v - 273.15, "kelvin": v - 273.15}[u]


def _from_c(c, u):
    return {"c": c, "celsius": c, "f": c * 9 / 5 + 32, "fahrenheit": c * 9 / 5 + 32,
            "k": c + 273.15, "kelvin": c + 273.15}[u]


def convert(value: float, a: str, b: str):
    a, b = _norm_unit(a), _norm_unit(b)
    if a in _TEMP and b in _TEMP:
        return _from_c(_to_c(value, a), b)
    for name, t in _TABLES.items():
        if name == "data":  # case-sensitive-ish: keep lowercase keys, but 'b' bit/byte ambiguity -> byte
            pass
        if a in t and b in t:
            return value * t[a] / t[b]
    return None


@register("tool.unit_convert", description="Convert between common units", nominal_ms=1)
async def unit_convert(node: NodeSpec, ctx: ExecContext) -> NodeResult:
    q = ctx.request.query.replace("°", " ")
    m = re.search(rf"(-?(?:{_NUM}))\s*([a-zA-Z/ ]{{1,22}}?)\s+(?:to|in|into|as)\s+([a-zA-Z/ ]{{1,22}}?)(?:[?.!,]|$)",
                  q.strip() + " ")
    if not m:
        return _res(node, ok=False, error="could not parse '<number> <unit> to <unit>'")
    value = float(m[1].replace(",", ""))
    a, b = m[2].strip(), m[3].strip()
    # unit text may carry leading words ("convert", "how many"); try trailing tokens
    at, bt = a.split(), b.split()
    out = None
    for i in range(len(at)):
        for k in range(len(bt), 0, -1):
            ua, ub = " ".join(at[i:]), " ".join(bt[:k])
            out = convert(value, ua, ub)
            if out is not None:
                a, b = ua, ub
                break
        if out is not None:
            break
    if out is None:
        return _res(node, ok=False, error=f"unknown or incompatible units: {a} -> {b}")
    return _res(node, output=f"{_fmt(value)} {a} = {_fmt(out)} {b}", meta={"value": out})
