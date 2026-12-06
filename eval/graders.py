"""Graders: grade(item, prediction) -> float in [0, 1]."""
from __future__ import annotations

import re
import string
from collections import Counter

_NUM = re.compile(r"-?\$?\s?-?\d[\d,]*(?:\.\d+)?|-?\.\d+")


def extract_number(text: str):
    if not text:
        return None
    t = text.replace("\u2212", "-")
    # strip thousands commas between digits
    t = re.sub(r"(?<=\d),(?=\d{3}\b)", "", t)
    matches = re.findall(r"-?\d+(?:\.\d+)?|-?\.\d+", t)
    if not matches:
        return None
    try:
        return float(matches[-1])
    except ValueError:
        return None


def grade_numeric(gold: str, pred: str) -> float:
    g = extract_number(str(gold))
    p = extract_number(pred or "")
    if g is None or p is None:
        return 0.0
    return 1.0 if abs(g - p) <= 1e-4 * max(1.0, abs(g)) or abs(g - p) <= 1e-4 else 0.0


_LET = "ABCDEFGHIJ"
_MCQ_PATTERNS = [
    r"(?:final\s+answer|correct\s+(?:answer|option|choice)|answer|option|choice)\s*(?:is|:|=|-)?\s*[:\-]?\s*\**\s*\(?\[?([A-Ja-j])\b\)?\]?",
    r"\\boxed\{\s*\(?([A-Ja-j])\)?\s*\}",
    r"^\s*\**\(?([A-Ja-j])\)?\**\s*[\.\):]?\s*$",
    r"^\s*\**\(?([A-Ja-j])\)?[\.\):]\s",
]


def extract_letter(text: str):
    if not text:
        return None
    t = text.strip()
    # explicit answer patterns: take the last occurrence
    cand = []
    for m in re.finditer(_MCQ_PATTERNS[0], t, flags=re.I):
        L = m.group(1)
        if L.isupper() or re.match(r"[\s\*\)\]]*($|[\n.,!:;])", t[m.end(1):]):
            cand.append(L)
    if cand:
        return cand[-1].upper()
    m = re.findall(_MCQ_PATTERNS[1], t)
    if m:
        return m[-1].upper()
    for pat in _MCQ_PATTERNS[2:]:
        m = re.findall(pat, t, flags=re.M)
        if m:
            return m[0].upper()
    m = re.findall(r"\(([A-D])\)", t)
    if m:
        return m[-1].upper()
    m = re.match(r"^\W*([A-Ja-j])(?:[.):,]|\s*$)", t)
    if m:
        return m.group(1).upper()
    return None


def grade_mcq(gold: str, pred: str) -> float:
    l = extract_letter(pred or "")
    return 1.0 if l is not None and l == str(gold).strip().upper() else 0.0


def normalize(s: str) -> str:
    s = (s or "").lower()
    s = "".join(ch for ch in s if ch not in set(string.punctuation))
    s = re.sub(r"\b(a|an|the)\b", " ", s)
    return " ".join(s.split())


def grade_contains(gold: str, pred: str) -> float:
    g = normalize(gold)
    return 1.0 if g and g in normalize(pred) else 0.0


def f1_score(gold: str, pred: str) -> float:
    g, p = normalize(gold).split(), normalize(pred).split()
    if not g or not p:
        return 0.0
    common = Counter(g) & Counter(p)
    n = sum(common.values())
    if n == 0:
        return 0.0
    pr, rc = n / len(p), n / len(g)
    return 2 * pr * rc / (pr + rc)


def grade_f1(gold: str, pred: str) -> float:
    if grade_contains(gold, pred):
        return 1.0
    return 1.0 if f1_score(gold, pred) >= 0.5 else 0.0


def grade(item: dict, prediction: str) -> float:
    g = item.get("grader", "contains")
    ans = item.get("answer", "")
    pred = prediction or ""
    if g == "any":
        return 1.0 if pred.strip() else 0.0
    if g == "numeric":
        return grade_numeric(ans, pred)
    if g == "mcq":
        return grade_mcq(ans, pred)
    if g == "f1":
        return grade_f1(ans, pred)
    return grade_contains(ans, pred)
