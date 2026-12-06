"""Model/Tool Graph Generation: stage 2 of the pipeline.

Given a complexity profile and a budget, the planner:
1. builds the set of *eligible* pathway templates (hard constraints: modality,
   tool availability, risk policy, models actually configured);
2. scores each one by **prior utility** (predicted success from capacity vs
   difficulty, minus predicted cost/latency from the live cost model) blended with
   the **learned bandit value** for this context (policy.py);
3. drops pathways whose predicted latency/cost exceed the remaining budget;
4. instantiates the winner as a concrete DAG (`ExecutionGraph`).

On escalation it picks the best *more capable* pathway, favouring ones that
address the specific failed confidence signal (e.g. weak grounding → add RAG,
verifier disagreement → multi-model ensemble).
"""
from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Callable, Optional

from .policy import LinUCBPolicy, context_vector
from ..runtime.providers import resolve
from ..runtime.telemetry import CostModel
from ..types import ComplexityProfile, ConfidenceReport, ExecutionGraph, NodeSpec, TaskType

N = NodeSpec


@dataclass
class Pathway:
    name: str
    tier: int
    capacity: float           # nominal ability, comparable to difficulty
    tiers_used: tuple[str, ...]
    uses_rag: bool = False
    uses_tool: bool = False
    verified: bool = False
    vision: bool = False


PATHWAYS: dict[str, Pathway] = {p.name: p for p in [
    Pathway("direct_small", 0, 0.50, ("small",)),
    Pathway("tool_small", 0, 0.65, ("small",), uses_tool=True),
    Pathway("direct_medium", 1, 0.62, ("medium",)),
    Pathway("rag_medium", 1, 0.68, ("medium",), uses_rag=True),
    Pathway("tool_medium", 1, 0.78, ("medium",), uses_tool=True),
    Pathway("vision_medium", 1, 0.60, ("medium",), vision=True),
    Pathway("direct_large", 2, 0.74, ("large",)),
    Pathway("rag_large", 2, 0.80, ("large",), uses_rag=True),
    Pathway("tool_large", 2, 0.88, ("large",), uses_tool=True),
    Pathway("verified_large", 3, 0.84, ("large", "verifier"), verified=True),
    Pathway("vision_verified", 3, 0.76, ("large", "verifier"), vision=True, verified=True),
    Pathway("ensemble_verified", 4, 0.90, ("large", "medium", "verifier"), verified=True),
]}

FIXED_MODES = {"fixed_small": "direct_small", "fixed_large": "direct_large",
               "fixed_rag": "rag_medium", "fixed_ensemble": "ensemble_verified"}


# ---------------------------------------------------------------- graph builders
def _tool_component(p: ComplexityProfile) -> str:
    return {"calculator": "tool.calculator", "unit_convert": "tool.unit_convert",
            "datetime": "tool.datetime"}.get(p.tool_hint or "", "tool.python_math")


def build_graph(name: str, p: ComplexityProfile, attempt: int, has_audio: bool,
                force_rag: bool = False) -> ExecutionGraph:
    pre = f"a{attempt}."
    nodes: list[NodeSpec] = []
    base_deps: list[str] = []
    if has_audio:
        nodes.append(N(id=pre + "stt", kind="audio", component="audio.transcribe", label="Speech → text"))
        base_deps = [pre + "stt"]

    def add(id_, kind, comp, deps=None, label="", **params):
        nodes.append(N(id=pre + id_, kind=kind, component=comp, depends_on=list(base_deps) + (deps or []),
                       params=params, label=label))
        return pre + id_

    pw = PATHWAYS[name]
    want_rag = pw.uses_rag or force_rag or (pw.verified and p.needs_retrieval >= 0.4)
    want_tool = pw.uses_tool or (pw.verified and p.needs_tool >= 0.5 and p.tool_hint is not None)
    ctx_deps: list[str] = []
    if want_rag:
        ctx_deps.append(add("rag", "retriever", "retriever.dense", label="Dense retrieval (FAISS)",
                            k=6 if pw.tier >= 2 else 4))
    if pw.vision:
        ctx_deps.append(add("vis", "vision", "vision.describe", label="Vision analysis"))

    answer: str
    if name == "direct_small":
        answer = add("small", "llm", "llm.small", ctx_deps, "Small LLM ×2 (self-consistency)", samples=2)
    elif name in ("tool_small", "tool_medium", "tool_large"):
        tier = {"tool_small": "small", "tool_medium": "medium", "tool_large": "large"}[name]
        comp = _tool_component(p)
        if comp == "tool.python_math":
            t = add("tool", "tool", comp, ctx_deps, f"Program-aided math ({tier})", tier=tier)
            llm = add("llm", "llm", f"llm.{tier}", ctx_deps, f"{tier.title()} LLM (cross-check)")
            answer = add("agg", "aggregator", "aggregator.select", [t, llm], "Select answer", prefer="tool")
        else:
            t = add("tool", "tool", comp, ctx_deps, comp.split(".")[1].replace("_", " ").title())
            answer = add("llm", "llm", f"llm.{tier}", ctx_deps + [t], f"{tier.title()} LLM + tool result")
    elif name in ("direct_medium", "rag_medium", "vision_medium"):
        answer = add("medium", "llm", "llm.medium", ctx_deps, "Medium LLM")
    elif name in ("direct_large", "rag_large"):
        answer = add("large", "llm", "llm.large", ctx_deps, "Large LLM")
    elif name in ("verified_large", "vision_verified"):
        cands = [add("large", "llm", "llm.large", ctx_deps, "Large LLM")]
        if want_tool and _tool_component(p) == "tool.python_math":
            cands.append(add("tool", "tool", "tool.python_math", ctx_deps, "Program-aided math", tier="large"))
        v = add("verify", "verifier", "verifier.judge", cands, "Verifier (independent model)")
        answer = add("agg", "aggregator", "aggregator.select", cands + [v], "Verified answer")
    elif name == "ensemble_verified":
        cands = [add("large", "llm", "llm.large", ctx_deps, "Large LLM"),
                 add("medium", "llm", "llm.medium", ctx_deps, "Medium LLM")]
        if want_tool and _tool_component(p) == "tool.python_math":
            cands.append(add("tool", "tool", "tool.python_math", ctx_deps, "Program-aided math", tier="large"))
        v = add("verify", "verifier", "verifier.judge", cands, "Verifier (independent model)")
        answer = add("agg", "aggregator", "aggregator.select", cands + [v], "Consensus answer")
    else:
        raise ValueError(name)
    return ExecutionGraph(pathway=name, tier=pw.tier, nodes=nodes, answer_node=answer)


# ------------------------------------------------------------------------ planner
def _sigmoid(z: float) -> float:
    return 1 / (1 + math.exp(-z))


class Planner:
    def __init__(self, policy: LinUCBPolicy, cost_model: CostModel, rag_ready: Callable[[], bool]) -> None:
        self.policy = policy
        self.cost = cost_model
        self.rag_ready = rag_ready

    # -- eligibility (hard constraints)
    def eligible(self, p: ComplexityProfile, has_image: bool) -> list[str]:
        out = []
        for name, pw in PATHWAYS.items():
            if any(resolve(t) is None for t in pw.tiers_used):
                continue
            if pw.vision != has_image:
                continue
            if pw.uses_rag and not self.rag_ready():
                continue
            if pw.uses_tool and p.tool_hint is None:
                continue
            if name == "tool_small" and p.tool_hint == "python_math":
                continue
            if p.task_type == TaskType.CHAT and pw.tier > 1:
                continue
            if p.risk >= 0.6 and not pw.verified and not has_image:
                continue   # policy: high-risk inputs always get independent verification
            out.append(name)
        return out

    def predict(self, g: ExecutionGraph) -> tuple[float, float]:
        """Predicted (latency_ms, cost_usd) of a graph using the live cost model (critical path)."""
        est = {n.id: self.cost.predict(n.component) for n in g.nodes}
        finish: dict[str, float] = {}
        for n in g.nodes:  # nodes are appended in topological order
            mult = n.params.get("samples", 1) if resolve("small") and resolve("small").provider == "ollama" else 1
            finish[n.id] = max([finish[d] for d in n.depends_on] or [0.0]) + est[n.id]["latency_ms"] * mult
        lat = max(finish.values()) if finish else 0.0
        cost = sum(est[n.id]["cost_usd"] * n.params.get("samples", 1) for n in g.nodes)
        return lat, cost

    def prior_quality(self, name: str, p: ComplexityProfile) -> float:
        pw = PATHWAYS[name]
        cap = pw.capacity
        if pw.uses_rag or (pw.verified and p.needs_retrieval >= 0.4):
            cap += 0.25 * p.needs_retrieval
        else:
            cap -= 0.25 * p.needs_retrieval
        if pw.uses_tool or (pw.verified and p.needs_tool >= 0.5):
            cap += 0.3 * p.needs_tool
        q = _sigmoid(8 * (cap - p.difficulty) + 0.5)
        if p.risk >= 0.4 and not pw.verified:
            q -= 0.25 * p.risk
        return q

    def rank(self, names: list[str], p: ComplexityProfile, attempt: int, has_audio: bool,
             explore: bool) -> list[dict]:
        x = context_vector(p)
        rows = []
        for name in names:
            g = build_graph(name, p, attempt, has_audio)
            lat, cost = self.predict(g)
            q = self.prior_quality(name, p)
            prior = LinUCBPolicy.reward(q, cost, lat)
            mean, bonus = self.policy.score(name, x, explore)
            pulls = self.policy.pulls.get(name, 0)
            lam = min(0.85, pulls / 15)       # trust the bandit more as evidence accumulates
            if pulls == 0 and self.policy.updates >= 50:
                # Untested arm in a trained policy: shrink its optimistic prior toward the
                # average learned reward, so unexplored arms don't win on priors alone.
                tried = [self.policy.reward_sum[a] / self.policy.pulls[a] for a in self.policy.pulls
                         if self.policy.pulls[a]]
                mean, lam = (sum(tried) / len(tried) if tried else prior), 0.5
            score = (1 - lam) * prior + lam * mean + (bonus if explore else 0.0)
            rows.append({"pathway": name, "graph": g, "lat": lat, "cost": cost, "q": q, "prior": prior,
                         "bandit": mean, "bonus": bonus, "lam": lam, "score": score})
        rows.sort(key=lambda r: r["score"], reverse=True)
        return rows

    def plan(self, p: ComplexityProfile, *, attempt: int, has_image: bool, has_audio: bool,
             lat_left: float, cost_left: float, mode: str = "adaptive", explore: bool = False,
             exclude: tuple[str, ...] = (), min_tier: int = -1,
             failed: Optional[ConfidenceReport] = None) -> Optional[ExecutionGraph]:
        if mode in FIXED_MODES:
            name = FIXED_MODES[mode]
            if has_image:
                name = "vision_medium" if mode != "fixed_ensemble" else "vision_verified"
            g = build_graph(name, p, attempt, has_audio, force_rag=(mode == "fixed_ensemble" and not has_image))
            g.est_latency_ms, g.est_cost_usd = self.predict(g)
            g.rationale = f"Fixed baseline '{mode}': same pathway for every input."
            return g
        names = [n for n in self.eligible(p, has_image) if n not in exclude and PATHWAYS[n].tier > min_tier]
        if not names:
            return None
        rows = self.rank(names, p, attempt, has_audio, explore)
        if failed is not None:   # escalation: favour pathways that fix the failing signal
            s = failed.signals
            for r in rows:
                pw = PATHWAYS[r["pathway"]]
                if s.get("retrieval_support", 1) < 0.5 and pw.uses_rag:
                    r["score"] += 0.15
                if (s.get("verifier", 1) < 0.5 or s.get("self_consistency", 1) < 0.6) and pw.verified:
                    r["score"] += 0.15
                if s.get("tool_agreement", 1) < 0.5 and pw.tier >= 2:
                    r["score"] += 0.1
            rows.sort(key=lambda r: r["score"], reverse=True)
        feasible = [r for r in rows if r["lat"] <= lat_left and r["cost"] <= cost_left]
        pick = feasible[0] if feasible else (min(rows, key=lambda r: (r["cost"], r["lat"])) if attempt == 1 else None)
        if pick is None:
            return None
        g: ExecutionGraph = pick["graph"]
        g.est_latency_ms, g.est_cost_usd = round(pick["lat"], 1), pick["cost"]
        alts = ", ".join(f"{r['pathway']} {r['score']:+.2f}" for r in rows[:4])
        g.rationale = (f"difficulty={p.difficulty:.2f} risk={p.risk:.2f} retrieval={p.needs_retrieval:.2f} "
                       f"tool={p.needs_tool:.2f} → '{g.pathway}' (p_success≈{pick['q']:.2f}, "
                       f"bandit weight {pick['lam']:.2f}). "
                       + ("" if feasible else "No pathway fits the budget; chose the cheapest. ")
                       + f"Ranked: {alts}")
        return g
