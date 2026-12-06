"""Answer normalisation helpers shared by components and confidence checks."""
from __future__ import annotations

import re
import string

_FINAL_RE = re.compile(r"final answer\s*[:\-]\s*(.+)", re.I)
_NUM_RE = re.compile(r"-?\$?\d[\d,]*(?:\.\d+)?")
_MCQ_RE = re.compile(r"^\(?([A-Da-d])\)?(?:[.):\s]|$)")
HEDGES = ("i'm not sure", "i am not sure", "i don't know", "i do not know", "cannot determine",
          "can't determine", "not enough information", "unable to", "uncertain", "it is unclear",
          "i cannot", "no information")


def extract_final(text: str) -> str:
    if not text:
        return ""
    m = None
    for m in _FINAL_RE.finditer(text):
        pass
    if m:
        return m.group(1).strip().strip("*").strip()
    lines = [l.strip() for l in text.strip().splitlines() if l.strip()]
    return lines[-1] if lines else ""


def normalize(s: str) -> str:
    s = s.lower().strip()
    s = s.translate(str.maketrans("", "", string.punctuation.replace(".", "")))
    s = re.sub(r"\b(a|an|the)\b", " ", s)
    return " ".join(s.split()).rstrip(".")


def to_number(s: str):
    nums = _NUM_RE.findall(s or "")
    if not nums:
        return None
    try:
        return float(nums[-1].replace(",", "").replace("$", ""))
    except ValueError:
        return None


def mcq_letter(s: str):
    m = _MCQ_RE.match((s or "").strip())
    return m.group(1).upper() if m else None


def answers_agree(a: str, b: str) -> bool:
    if not a or not b:
        return False
    la, lb = mcq_letter(a), mcq_letter(b)
    if la and lb:
        return la == lb
    na, nb = to_number(a), to_number(b)
    if na is not None and nb is not None and min(len(a), len(b)) < 40:
        return abs(na - nb) <= 1e-6 * max(1.0, abs(na))
    a2, b2 = normalize(a), normalize(b)
    if a2 == b2 or (a2 and b2 and (a2 in b2 or b2 in a2)):
        return True
    ta, tb = set(a2.split()), set(b2.split())
    if not ta or not tb:
        return False
    return len(ta & tb) / min(len(ta), len(tb)) >= 0.6


def hedging_score(text: str) -> float:
    """1.0 = confident language, lower when the model hedges."""
    t = (text or "").lower()
    hits = sum(h in t for h in HEDGES)
    return max(0.0, 1.0 - 0.35 * hits)
