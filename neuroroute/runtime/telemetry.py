"""Cost/latency tracking: per-component running estimates + request statistics.

The planner uses the component estimates to predict a pathway's latency and
cost *before* running it, so it can respect the request budget. The estimates
self-update from every execution (exponential moving average).
"""
from __future__ import annotations

import json
import threading
from collections import Counter, deque
from typing import Optional

from ..components.base import META
from ..config import DATA_DIR
from ..types import InferenceResponse, NodeResult

COSTMODEL_PATH = DATA_DIR / "cost_model.json"
_ALPHA = 0.2


class CostModel:
    def __init__(self) -> None:
        self.lock = threading.Lock()
        self.est: dict[str, dict[str, float]] = {}
        if COSTMODEL_PATH.exists():
            try:
                self.est = json.loads(COSTMODEL_PATH.read_text())
            except Exception:
                self.est = {}

    def observe(self, r: NodeResult) -> None:
        if not r.ok:
            return
        with self.lock:
            e = self.est.setdefault(r.component, {"latency_ms": r.latency_ms, "cost_usd": r.cost_usd,
                                                  "tokens": float(r.tokens_in + r.tokens_out), "n": 0})
            for k, v in (("latency_ms", r.latency_ms), ("cost_usd", r.cost_usd),
                         ("tokens", float(r.tokens_in + r.tokens_out))):
                e[k] = (1 - _ALPHA) * e[k] + _ALPHA * v
            e["n"] += 1

    def predict(self, component: str) -> dict[str, float]:
        e = self.est.get(component)
        if e:
            return e
        nominal = META.get(component, {}).get("nominal_ms", 500.0)
        # Unseen component: price a nominal call (in/out tokens) at the bound model's list price.
        tier = {"llm.small": "small", "llm.medium": "medium", "llm.large": "large", "verifier.judge": "verifier",
                "vision.describe": "vision", "tool.python_math": "medium"}.get(component)
        cost, tokens = 0.0, 0.0
        if tier:
            from .providers import resolve
            spec = resolve(tier)
            if spec is not None:
                tin, tout = {"small": (250, 150), "medium": (300, 400), "large": (400, 900),
                             "verifier": (700, 150), "vision": (900, 300)}[tier]
                cost, tokens = (tin * spec.price_in + tout * spec.price_out) / 1e6, float(tin + tout)
        return {"latency_ms": nominal, "cost_usd": cost, "tokens": tokens, "n": 0}

    def save(self) -> None:
        COSTMODEL_PATH.parent.mkdir(parents=True, exist_ok=True)
        with self.lock:
            COSTMODEL_PATH.write_text(json.dumps(self.est, indent=1))


class Stats:
    """Rolling statistics over recent requests, served at /api/stats."""

    def __init__(self, maxlen: int = 500) -> None:
        self.recent: deque[InferenceResponse] = deque(maxlen=maxlen)
        self.large_ref: Optional[dict[str, float]] = None   # avg cost/latency of fixed_large for savings estimate

    def record(self, resp: InferenceResponse) -> None:
        self.recent.append(resp)

    def summary(self, cost_model: CostModel) -> dict:
        rs = [r for r in self.recent if r.mode == "adaptive"]
        n = len(rs)
        if n == 0:
            return {"requests": 0, "avg_latency_ms": 0, "avg_cost_usd": 0, "avg_confidence": 0,
                    "pathway_counts": {}, "escalation_rate": 0, "est_savings_vs_large_pct": None}
        pc = Counter(a.graph.pathway for r in rs for a in r.attempts[:1])
        avg_cost = sum(r.total_cost_usd for r in rs) / n
        large = cost_model.predict("llm.large")
        savings = None
        if large.get("n", 0) > 0 and large["cost_usd"] > 0:
            savings = round(100 * (1 - avg_cost / large["cost_usd"]), 1)
        return {
            "requests": n,
            "avg_latency_ms": round(sum(r.total_latency_ms for r in rs) / n, 1),
            "avg_cost_usd": avg_cost,
            "avg_confidence": round(sum(r.final_confidence for r in rs) / n, 3),
            "pathway_counts": dict(pc),
            "escalation_rate": round(sum(len(r.attempts) > 1 for r in rs) / n, 3),
            "est_savings_vs_large_pct": savings,
        }
