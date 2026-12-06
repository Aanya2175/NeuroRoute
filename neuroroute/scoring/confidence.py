"""Confidence Check: stage 4 of the pipeline.

Combines independent signals into one calibrated score. Every signal is in [0, 1]
and only the signals the pathway actually produced are used:

| signal              | source                                                      |
|---------------------|-------------------------------------------------------------|
| self_consistency    | agreement between repeated samples of the same model        |
| cross_model         | agreement between different models / tool and model         |
| tool_agreement      | program-aided answer == model's answer                      |
| verifier            | independent verifier model's judgement                      |
| retrieval_support   | retrieval score + lexical grounding of answer in passages   |
| hedging             | absence of uncertainty language                             |
| format              | a clean final answer could be extracted                     |
| prior               | tier capacity vs estimated difficulty/risk                  |

Weights are hand-set defaults, optionally replaced by a logistic calibrator fitted
on the train split (`scripts/train_router.py` → data/calibrator.json).
"""
from __future__ import annotations

import json
import math
import re
from typing import Optional

from .answers import answers_agree, extract_final, hedging_score, normalize
from ..config import DATA_DIR
from ..types import ComplexityProfile, ConfidenceReport, ExecutionGraph, NodeResult

CALIBRATOR_PATH = DATA_DIR / "calibrator.json"

DEFAULT_WEIGHTS = {"self_consistency": 1.2, "cross_model": 1.5, "tool_agreement": 1.6, "verifier": 2.2,
                   "retrieval_support": 1.0, "hedging": 0.6, "format": 0.4, "prior": 1.0}
TIER_PRIOR = {0: 0.62, 1: 0.72, 2: 0.80, 3: 0.86, 4: 0.88}


class Calibrator:
    def __init__(self) -> None:
        self.coef: Optional[dict[str, float]] = None
        self.intercept = 0.0
        if CALIBRATOR_PATH.exists():
            try:
                d = json.loads(CALIBRATOR_PATH.read_text())
                self.coef, self.intercept = d["coef"], d["intercept"]
            except Exception:
                self.coef = None

    def __call__(self, sig: dict[str, float]) -> float:
        if self.coef:
            z = self.intercept + sum(self.coef.get(k, 0.0) * v for k, v in sig.items())
            # Missing signals contribute 0, so use the weighted mean as a blend for stability.
            return 0.5 * (1 / (1 + math.exp(-z))) + 0.5 * _weighted(sig)
        return _weighted(sig)


def _weighted(sig: dict[str, float]) -> float:
    num = sum(DEFAULT_WEIGHTS.get(k, 0.5) * v for k, v in sig.items())
    den = sum(DEFAULT_WEIGHTS.get(k, 0.5) for k in sig)
    return num / den if den else 0.5


_calibrator = Calibrator()


def reload_calibrator() -> None:
    global _calibrator
    _calibrator = Calibrator()


def _grounding(answer: str, passages: list[dict]) -> float:
    toks = [t for t in normalize(answer).split() if len(t) > 2]
    if not toks:
        return 0.5
    text = normalize(" ".join(p["text"] for p in passages))
    return sum(t in text for t in toks) / len(toks)


def assess(graph: ExecutionGraph, results: dict[str, NodeResult], profile: Optional[ComplexityProfile],
           threshold: float) -> ConfidenceReport:
    ans = results.get(graph.answer_node)
    if ans is None or not ans.ok or not ans.output:
        return ConfidenceReport(score=0.0, signals={"answer_ok": 0.0}, passed=False,
                                reason=f"answer node failed: {ans.error if ans else 'missing'}")
    text = str(ans.output)
    final = extract_final(text)
    rs = [results[n.id] for n in graph.nodes if n.id in results]
    sig: dict[str, float] = {}

    llms = [r for r in rs if r.kind == "llm" and r.ok]
    sc = [r.meta.get("self_agreement") for r in llms if r.meta.get("samples", 1) > 1]
    if sc:
        sig["self_consistency"] = float(min(sc))
    finals = [extract_final(str(r.output)) for r in llms]
    if len(finals) >= 2:
        pairs = [(a, b) for i, a in enumerate(finals) for b in finals[i + 1:]]
        sig["cross_model"] = sum(answers_agree(a, b) for a, b in pairs) / len(pairs)
    tools = [r for r in rs if r.kind == "tool"]
    if tools:
        t = tools[0]
        if not t.ok:
            sig["tool_agreement"] = 0.2
        elif llms:
            sig["tool_agreement"] = 1.0 if any(answers_agree(str(t.output), f) for f in finals) else 0.35
        else:
            sig["tool_agreement"] = 0.8
    ver = next((r for r in rs if r.kind == "verifier" and r.ok), None)
    if ver is not None:
        v = ver.output
        c = float(v.get("confidence", 0.5))
        sig["verifier"] = {"correct": 0.5 + 0.5 * c, "incorrect": 0.5 * (1 - c) + (0.25 if v.get("corrected_answer") else 0),
                           }.get(v.get("verdict"), 0.45)
    ret = next((r for r in rs if r.kind == "retriever" and r.ok and r.output), None)
    if ret is not None:
        top = float(ret.meta.get("top_score", 0.5))
        sig["retrieval_support"] = round(0.5 * min(1.0, max(0.0, (top - 0.5) / 0.35)) + 0.5 * _grounding(final, ret.output), 3)
    sig["hedging"] = hedging_score(text)
    sig["format"] = 1.0 if re.search(r"final answer", text, re.I) and final else 0.6
    prior = TIER_PRIOR.get(graph.tier, 0.7)
    if profile is not None:
        prior -= 0.25 * max(0.0, profile.difficulty - 0.4) + 0.15 * profile.risk
    sig["prior"] = round(max(0.05, min(1.0, prior)), 3)

    score = _calibrator(sig)
    reason = "ok"
    # Hard gates: these failure modes are never "confident".
    if profile is not None and profile.risk >= 0.6 and ver is None:
        score, reason = min(score, threshold - 0.05), "high-risk answer without verification"
    if ver is not None and ver.output.get("verdict") == "incorrect" and ver.output.get("confidence", 0) >= 0.7 \
            and not ver.output.get("corrected_answer"):
        score, reason = min(score, 0.4), "verifier rejected the answer"
    score = round(max(0.0, min(1.0, score)), 3)
    passed = score >= threshold
    if reason == "ok":
        weakest = min(sig.items(), key=lambda kv: kv[1])
        reason = "confident" if passed else f"low confidence (weakest signal: {weakest[0]}={weakest[1]:.2f})"
    return ConfidenceReport(score=score, signals={k: round(v, 3) for k, v in sig.items()}, passed=passed,
                            reason=reason)
