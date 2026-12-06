"""Self-optimizing routing policy: a contextual bandit (disjoint LinUCB).

Arms = pathway templates. Context = the complexity profile as a vector.
Reward  r = quality - w_c * cost/cost_norm - w_l * latency/latency_norm,
where quality is ground-truth correctness when available (offline training on
the benchmark's train split) and calibrated confidence otherwise (online).

The bandit learns, per region of input space, which pathway gives the best
quality-per-compute. It is combined with a rule-based prior (planner.py) so
the system behaves sensibly on cold start.
"""
from __future__ import annotations

import json
import threading

import numpy as np

from ..config import ENGINE, POLICY_PATH
from ..types import ComplexityProfile, TaskType

TASKS = [t.value for t in TaskType]


def context_vector(p: ComplexityProfile) -> np.ndarray:
    onehot = [1.0 if p.task_type.value == t else 0.0 for t in TASKS]
    return np.asarray([1.0, p.difficulty, p.risk, p.needs_retrieval, p.needs_tool,
                       p.difficulty * p.risk, *onehot], dtype=np.float64)


DIM = 6 + len(TASKS)


class LinUCBPolicy:
    def __init__(self, arms: list[str], alpha: float = ENGINE.exploration, ridge: float = 1.0) -> None:
        self.alpha = alpha
        self.lock = threading.Lock()
        self.A = {a: np.eye(DIM) * ridge for a in arms}
        self.b = {a: np.zeros(DIM) for a in arms}
        self.pulls = {a: 0 for a in arms}
        self.reward_sum = {a: 0.0 for a in arms}
        self.updates = 0
        self.load()

    # --------------------------------------------------------------- scoring
    def score(self, arm: str, x: np.ndarray, explore: bool = True) -> tuple[float, float]:
        """Return (expected reward, uncertainty bonus) for an arm."""
        A_inv = np.linalg.inv(self.A[arm])
        theta = A_inv @ self.b[arm]
        mean = float(theta @ x)
        bonus = float(self.alpha * np.sqrt(x @ A_inv @ x)) if explore else 0.0
        return mean, bonus

    def update(self, arm: str, x: np.ndarray, reward: float) -> None:
        if arm not in self.A:
            return
        with self.lock:
            self.A[arm] += np.outer(x, x)
            self.b[arm] += reward * x
            self.pulls[arm] += 1
            self.reward_sum[arm] += reward
            self.updates += 1

    @staticmethod
    def reward(quality: float, cost_usd: float, latency_ms: float) -> float:
        return (quality
                - ENGINE.reward_cost_weight * min(cost_usd / ENGINE.cost_norm_usd, 3.0)
                - ENGINE.reward_latency_weight * min(latency_ms / ENGINE.latency_norm_ms, 3.0))

    # ----------------------------------------------------------- persistence
    def snapshot(self) -> dict:
        return {"arms": [{"pathway": a, "pulls": self.pulls[a],
                          "mean_reward": round(self.reward_sum[a] / self.pulls[a], 4) if self.pulls[a] else None}
                         for a in self.A], "total_updates": self.updates, "alpha": self.alpha}

    def save(self) -> None:
        POLICY_PATH.parent.mkdir(parents=True, exist_ok=True)
        with self.lock:
            POLICY_PATH.write_text(json.dumps({
                "A": {a: m.tolist() for a, m in self.A.items()}, "b": {a: v.tolist() for a, v in self.b.items()},
                "pulls": self.pulls, "reward_sum": self.reward_sum, "updates": self.updates, "dim": DIM}))

    def load(self) -> None:
        if not POLICY_PATH.exists():
            return
        try:
            d = json.loads(POLICY_PATH.read_text())
            if d.get("dim") != DIM:
                return
            for a in self.A:
                if a in d["A"]:
                    self.A[a] = np.asarray(d["A"][a])
                    self.b[a] = np.asarray(d["b"][a])
                    self.pulls[a] = d["pulls"].get(a, 0)
                    self.reward_sum[a] = d["reward_sum"].get(a, 0.0)
            self.updates = d.get("updates", 0)
        except Exception:
            pass

    def reset(self) -> None:
        for a in self.A:
            self.A[a] = np.eye(DIM)
            self.b[a] = np.zeros(DIM)
            self.pulls[a] = 0
            self.reward_sum[a] = 0.0
        self.updates = 0
