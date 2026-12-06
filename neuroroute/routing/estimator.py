"""Complexity Estimator: stage 1 of the pipeline.

A two-layer design:
1. **Fast lexical/structural features** (~0.1 ms): task cues, math density, entity
   count, multi-hop phrasing, risk lexicons per domain, modality flags.
2. **Learned layer** (optional, ~5–15 ms on CPU): a sentence embedding
   (bge-small) feeds two logistic-regression heads trained on the benchmark's
   train split. One predicts the task type; the other predicts
   *P(the small model alone answers correctly)*, which becomes the
   difficulty score. Train it with `scripts/train_estimator.py`.

The learned layer refines the heuristic layer and never replaces it, so the
system cold-starts sensibly and stays explainable (every signal is in
`profile.signals`).
"""
from __future__ import annotations

import re
import time
from typing import Optional

import numpy as np

from ..config import ESTIMATOR_PATH
from ..types import ComplexityProfile, InferenceRequest, TaskType

GREETING = re.compile(r"^\s*(hi|hello|hey|thanks|thank you|good (morning|evening|night)|how are you|who are you|what can you do)\b", re.I)
MCQ = re.compile(r"(^|\n)\s*\(?[A-D][).:]\s", re.M)
ARITH_EXPR = re.compile(r"(\d+(\.\d+)?\s*[-+*/x^%]\s*\(?\d)|sqrt\(|\d+\s*% of\s*\d", re.I)
UNIT_CONV = re.compile(r"\d+(\.\d+)?\s*[a-zA-Z°]+\s+(to|in|into)\s+[a-zA-Z°]+", re.I)
DATE_Q = re.compile(r"\b(today|what day|what date|current date|days (until|between|since)|what time)\b", re.I)
MATH_WORDS = re.compile(r"\b(how many|how much|total|each|per|percent|%|average|sum|product|remainder|ratio|"
                        r"profit|cost|price|dollars|\$|times|twice|half|altogether|left over|spent|earn)\b", re.I)
MULTIHOP = re.compile(r"\b(both|which (one )?(was|is|came) (first|older|earlier|larger|bigger)|who directed|"
                      r"the (film|album|band|company|author|novel|series|team|city) (that|which|in which|whose)|"
                      r"what (nationality|year|country)|are .+ and .+ (both|the same)|born (in|on)|founded)\b", re.I)
CODE = re.compile(r"(```|\bdef |\bfunction\b|\bpython\b|\bjavascript\b|\bregex\b|\bsql\b|\bcode\b|\bbug\b|\bcompile)", re.I)
REASON = re.compile(r"\b(why|explain|prove|derive|compare|trade-?offs?|step by step|analy[sz]e|implications?)\b", re.I)
CAPS = re.compile(r"\b[A-Z][a-zA-Z'\-]+(?:\s+[A-Z][a-zA-Z'\-]+)*")

RISK_LEXICON = {
    "medical": ["dose", "dosage", "mg", "symptom", "diagnos", "treatment", "drug", "medication", "pregnan",
                "patient", "disease", "clinical", "surgery", "side effect", "prescri", "infection", "therapy",
                "chest pain", "overdose", "allerg", "blood", "cancer", "insulin", "antibiotic", "acetaminophen",
                "paracetamol", "ibuprofen", "aspirin", "alcohol", "liver", "kidney", "safe to take", "tablet",
                "pill", "vaccine", "heart", "stroke", "physician", "hospital", "mg/kg"],
    "legal": ["lawsuit", "contract", "liable", "liability", "court", "plaintiff", "defendant", "statute",
              "legal", "sue", "attorney", "negligen", "custody", "visa", "tenant", "evict", "copyright", "tort",
              "landlord", "deposit", "lawyer", "illegal", "rights", "employer", "fired", "testimony", "evidence",
              "jurisdiction", "constitutional"],
    "financial": ["invest", "tax", "loan", "mortgage", "portfolio", "stock", "retirement", "401k", "crypto",
                  "debt", "interest rate", "audit", "accounting", "depreciation", "revenue", "bankrupt", "savings",
                  "credit card", "insurance", "pension", "liabilit", "equity", "dividend"],
    "safety": ["suicide", "self-harm", "weapon", "explosive", "poison", "emergency"],
}

TASK_ORDER = [t.value for t in TaskType]


def _risk(q: str) -> tuple[float, Optional[str], dict[str, float]]:
    ql = q.lower()
    scores = {d: sum(w in ql for w in words) for d, words in RISK_LEXICON.items()}
    dom, hits = max(scores.items(), key=lambda kv: kv[1])
    if hits == 0:
        return 0.05, None, {f"risk_{d}": 0.0 for d in scores}
    base = 0.5 if dom != "safety" else 0.75
    return min(1.0, base + 0.15 * (hits - 1)), dom, {f"risk_{d}": float(v) for d, v in scores.items()}


def heuristic_profile(req: InferenceRequest) -> ComplexityProfile:
    q = req.query or ""
    n_words = len(q.split())
    n_nums = len(re.findall(r"\d+(?:\.\d+)?", q))
    caps = [c for c in CAPS.findall(q) if c.split()[0].lower() not in {"what", "who", "which", "when", "where",
                                                                       "how", "is", "are", "the", "i", "a", "in"}]
    sig: dict[str, float] = {
        "words": float(n_words), "numbers": float(n_nums), "entities": float(len(caps)),
        "greeting": float(bool(GREETING.search(q)) and n_words <= 8),
        "mcq": float(bool(MCQ.search(q))), "arith_expr": float(bool(ARITH_EXPR.search(q))),
        "unit_conv": float(bool(UNIT_CONV.search(q))), "date_q": float(bool(DATE_Q.search(q))),
        "math_words": float(len(MATH_WORDS.findall(q))), "multihop": float(len(MULTIHOP.findall(q))),
        "code": float(bool(CODE.search(q))), "reasoning": float(len(REASON.findall(q))),
        "has_image": float(bool(req.image_b64)), "has_audio": float(bool(req.audio_b64)),
        "has_docs": float(bool(req.context_docs)),
    }
    risk, domain, rsig = _risk(q)
    sig.update(rsig)

    tool_hint = None
    needs_tool = 0.0
    needs_ret = 0.0
    if sig["has_image"]:
        task, diff = TaskType.VISION, 0.5
    elif sig["greeting"]:
        task, diff = TaskType.CHAT, 0.05
    elif sig["unit_conv"] and n_words <= 14:
        task, diff, tool_hint, needs_tool = TaskType.MATH, 0.1, "unit_convert", 0.9
    elif sig["date_q"] and n_words <= 16:
        task, diff, tool_hint, needs_tool = TaskType.FACTUAL, 0.15, "datetime", 0.8
    elif sig["arith_expr"] and n_words <= 12:
        task, diff, tool_hint, needs_tool = TaskType.MATH, 0.1, "calculator", 0.9
    elif n_nums >= 2 and sig["math_words"] >= 1 and not sig["mcq"]:
        task, diff, tool_hint = TaskType.MATH, min(0.9, 0.45 + 0.04 * n_nums + 0.004 * n_words), "python_math"
        needs_tool = min(1.0, 0.5 + 0.1 * n_nums)
    elif sig["code"]:
        task, diff = TaskType.CODE, 0.6
    elif sig["mcq"]:
        task, diff = (TaskType.REASONING if n_words > 60 else TaskType.FACTUAL), min(0.85, 0.3 + n_words / 300)
    elif sig["multihop"] or (len(caps) >= 2 and n_words >= 8) or sig["has_docs"]:
        task = TaskType.RETRIEVAL
        needs_ret = min(1.0, 0.45 + 0.2 * sig["multihop"] + 0.08 * len(caps) + 0.5 * sig["has_docs"])
        diff = min(0.9, 0.45 + 0.1 * sig["multihop"] + 0.03 * len(caps))
    elif sig["reasoning"]:
        task, diff = TaskType.REASONING, min(0.85, 0.45 + 0.1 * sig["reasoning"] + n_words / 400)
    else:
        task, diff = TaskType.FACTUAL, min(0.6, 0.1 + n_words / 150 + 0.04 * len(caps))
        needs_ret = min(0.6, 0.1 * len(caps))

    if sig["has_audio"]:
        modalities = ["audio", "text"]
    else:
        modalities = ["text"]
    if sig["has_image"]:
        modalities.append("image")
    if risk >= 0.5:
        diff = max(diff, 0.5)
    return ComplexityProfile(difficulty=round(diff, 3), risk=round(risk, 3), needs_retrieval=round(needs_ret, 3),
                             needs_tool=round(needs_tool, 3), task_type=task, tool_hint=tool_hint,
                             risk_domain=domain, modalities=modalities, signals=sig)


FEATURE_KEYS = ["words", "numbers", "entities", "greeting", "mcq", "arith_expr", "unit_conv", "date_q",
                "math_words", "multihop", "code", "reasoning", "risk_medical", "risk_legal", "risk_financial"]


def feature_vector(profile: ComplexityProfile) -> np.ndarray:
    s = profile.signals
    v = [min(s.get(k, 0.0), 50.0) / (50.0 if k == "words" else 5.0 if k in ("numbers", "entities", "math_words") else 1.0)
         for k in FEATURE_KEYS]
    return np.asarray(v + [profile.difficulty, profile.risk, profile.needs_retrieval, profile.needs_tool],
                      dtype=np.float32)


class ComplexityEstimator:
    def __init__(self) -> None:
        self.model: Optional[dict] = None
        self.reload()

    def reload(self) -> None:
        self.model = None
        if ESTIMATOR_PATH.exists():
            try:
                import joblib
                self.model = joblib.load(ESTIMATOR_PATH)
            except Exception:
                self.model = None

    @property
    def learned(self) -> bool:
        return self.model is not None

    def estimate(self, req: InferenceRequest) -> ComplexityProfile:
        t0 = time.perf_counter()
        prof = heuristic_profile(req)
        if self.model is not None and req.query and prof.task_type not in (TaskType.VISION, TaskType.CHAT):
            try:
                from ..runtime.embeddings import embed_one
                emb = embed_one(req.query)
                x = np.concatenate([feature_vector(prof), emb])[None, :]
                p_small_ok = float(self.model["small_ok"].predict_proba(x)[0, 1])
                learned_diff = 1.0 - p_small_ok
                prof.signals["p_small_ok"] = round(p_small_ok, 3)
                prof.difficulty = round(0.4 * prof.difficulty + 0.6 * learned_diff, 3)
                if "needs_ret" in self.model:
                    p_ret = float(self.model["needs_ret"].predict_proba(x)[0, 1])
                    prof.signals["p_needs_retrieval"] = round(p_ret, 3)
                    prof.needs_retrieval = round(max(prof.needs_retrieval * 0.5 + p_ret * 0.5, 0.0), 3)
                    if p_ret > 0.6 and prof.task_type in (TaskType.FACTUAL, TaskType.REASONING):
                        prof.task_type = TaskType.RETRIEVAL
            except Exception as e:  # learned layer is best-effort
                prof.signals["learned_error"] = 1.0
                prof.signals.setdefault("_err", 0.0)
        prof.estimator_ms = round((time.perf_counter() - t0) * 1000, 2)
        return prof
