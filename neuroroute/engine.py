"""The NeuroRoute engine: estimate → plan → execute → confidence → escalate/stop → learn."""
from __future__ import annotations

import asyncio
import time
from typing import Awaitable, Callable, Optional

from .components import load_all
from .components.base import ExecContext, run_component
from .scoring.confidence import assess
from .config import ENGINE, INDEX_DIR
from .routing.estimator import ComplexityEstimator
from .routing.planner import PATHWAYS, Planner
from .routing.policy import LinUCBPolicy, context_vector
from .runtime.telemetry import CostModel, Stats
from .types import (AttemptRecord, ExecutionGraph, InferenceRequest, InferenceResponse, NodeResult,
                    TraceEvent)

Emit = Optional[Callable[[TraceEvent], Awaitable[None]]]
NODE_TIMEOUT_S = 300


def _truncate(r: NodeResult, n: int = 800) -> dict:
    d = r.model_dump()
    if isinstance(d["output"], str) and len(d["output"]) > n:
        d["output"] = d["output"][:n] + "…"
    elif isinstance(d["output"], list):
        d["output"] = [{**x, "text": x.get("text", "")[:240]} if isinstance(x, dict) else x for x in d["output"]]
    d["meta"] = {k: v for k, v in d["meta"].items() if k != "trace"}
    return d


def critical_path_ms(g: ExecutionGraph, results: dict) -> float:
    """Compute latency of a graph = longest dependency chain of node latencies.

    Node latencies exclude provider rate-limit queueing, so this measures the
    pathway's own latency, independent of free-tier throttling.
    """
    finish: dict[str, float] = {}
    for n in g.nodes:   # nodes are stored in topological order
        start = max([finish.get(d, 0.0) for d in n.depends_on] or [0.0])
        r = results.get(n.id)
        finish[n.id] = start + (r.latency_ms if r is not None else 0.0)
    return max(finish.values()) if finish else 0.0


class Engine:
    _shared: Optional[dict] = None

    def __init__(self, learn: Optional[bool] = None, explore: bool = False) -> None:
        load_all()
        # Policy, cost model and stats are shared process-wide so the system improves over time.
        if Engine._shared is None:
            Engine._shared = {"policy": LinUCBPolicy(list(PATHWAYS)), "cost": CostModel(),
                              "stats": Stats(), "estimator": ComplexityEstimator()}
        s = Engine._shared
        self.policy: LinUCBPolicy = s["policy"]
        self.cost: CostModel = s["cost"]
        self.stats: Stats = s["stats"]
        self.estimator: ComplexityEstimator = s["estimator"]
        self.planner = Planner(self.policy, self.cost, lambda: (INDEX_DIR / "faiss.index").exists())
        self.learn = ENGINE.learn_online if learn is None else learn
        self.explore = explore

    # ---------------------------------------------------------------- execution
    async def _execute(self, g: ExecutionGraph, ctx: ExecContext, attempt: int, deadline: float,
                       emit: Emit, rid: str) -> None:
        pending = {n.id: n for n in g.nodes}
        running: dict[str, asyncio.Task] = {}

        async def run(n):
            if emit:
                await emit(TraceEvent(type="node_start", request_id=rid, data={
                    "attempt": attempt, "node_id": n.id, "component": n.component, "kind": n.kind,
                    "label": n.label}))
            # Memoise identical calls inside one request (e.g. retrieval reused on escalation).
            key = (n.component, repr(sorted(n.params.items())), tuple(ctx.results[d].output.__repr__()[:64]
                                                                       for d in n.depends_on if d in ctx.results))
            memo = ctx.scratch.setdefault("memo", {})
            if n.kind in ("retriever", "audio", "vision") and key in memo:
                cached: NodeResult = memo[key]
                res = cached.model_copy(update={"node_id": n.id, "latency_ms": 0.1, "cost_usd": 0.0,
                                                "tokens_in": 0, "tokens_out": 0,
                                                "meta": {**cached.meta, "cached": True}})
            else:
                # Hard safety timeout only. The latency *budget* is enforced on measured compute
                # latency (planning + stop rules), so provider queueing never kills a node.
                try:
                    res = await asyncio.wait_for(run_component(n, ctx), timeout=NODE_TIMEOUT_S)
                except asyncio.TimeoutError:
                    res = NodeResult(node_id=n.id, component=n.component, kind=n.kind, ok=False,
                                     error=f"timed out after {NODE_TIMEOUT_S}s")
                memo[key] = res
                self.cost.observe(res)
            ctx.results[n.id] = res
            if emit:
                await emit(TraceEvent(type="node_end", request_id=rid,
                                      data={"attempt": attempt, "result": _truncate(res)}))

        while pending or running:
            ready = [n for n in pending.values() if all(d in ctx.results for d in n.depends_on)]
            for n in ready:
                running[n.id] = asyncio.create_task(run(n))
                del pending[n.id]
            if not running:
                for n in pending.values():   # unreachable (should not happen with valid DAGs)
                    ctx.results[n.id] = NodeResult(node_id=n.id, component=n.component, kind=n.kind,
                                                   ok=False, error="unresolved dependency")
                break
            done, _ = await asyncio.wait(running.values(), return_when=asyncio.FIRST_COMPLETED)
            for nid in [k for k, t in running.items() if t in done]:
                running.pop(nid)

    # --------------------------------------------------------------------- run
    async def run_pathway(self, req: InferenceRequest, pathway: str) -> tuple[InferenceResponse, ExecutionGraph]:
        """Run exactly one pathway, without escalation or learning (used for offline training)."""
        from .routing.planner import build_graph
        profile = self.estimator.estimate(req)
        ctx = ExecContext(request=req, profile=profile)
        g = build_graph(pathway, profile, 1, bool(req.audio_b64))
        t0 = time.perf_counter()
        await self._execute(g, ctx, 1, t0 + req.budget.max_latency_ms / 1000, None, req.request_id)
        rs = [ctx.results[x.id] for x in g.nodes if x.id in ctx.results]
        conf = assess(g, ctx.results, profile, req.budget.target_confidence)
        ans = ctx.results.get(g.answer_node)
        ms = critical_path_ms(g, ctx.results) + profile.estimator_ms
        rec = AttemptRecord(attempt=1, graph=g, results=rs, answer=str(ans.output) if ans and ans.ok else "",
                            confidence=conf, latency_ms=ms, cost_usd=sum(r.cost_usd for r in rs),
                            tokens=sum(r.tokens_in + r.tokens_out for r in rs))
        return InferenceResponse(request_id=req.request_id, answer=rec.answer, profile=profile, attempts=[rec],
                                 final_confidence=conf.score, stop_reason="fixed", total_latency_ms=ms,
                                 total_cost_usd=rec.cost_usd, total_tokens=rec.tokens, mode=pathway), g

    async def run(self, req: InferenceRequest, emit: Emit = None,
                  ground_truth: Optional[float] = None) -> InferenceResponse:
        rid = req.request_id
        t_start = time.perf_counter()
        b = req.budget
        threshold = b.target_confidence or ENGINE.confidence_threshold
        deadline = t_start + b.max_latency_ms / 1000

        profile = self.estimator.estimate(req)
        if emit:
            await emit(TraceEvent(type="estimate", request_id=rid, data={"profile": profile.model_dump()}))

        ctx = ExecContext(request=req, profile=profile)
        attempts: list[AttemptRecord] = []
        spent_cost = 0.0
        spent_tokens = 0
        tried: list[str] = []
        stop_reason = "fixed" if req.mode != "adaptive" else "max_escalations"
        failed = None
        g = self.planner.plan(profile, attempt=1, has_image=bool(req.image_b64), has_audio=bool(req.audio_b64),
                              lat_left=b.max_latency_ms, cost_left=b.max_cost_usd, mode=req.mode,
                              explore=self.explore)
        while g is not None:
            n = len(attempts) + 1
            elapsed = profile.estimator_ms + sum(a.latency_ms for a in attempts)
            if emit:
                await emit(TraceEvent(type="plan", request_id=rid, data={
                    "attempt": n, "graph": g.model_dump(),
                    "budget_left": {"latency_ms": round(b.max_latency_ms - elapsed),
                                    "cost_usd": b.max_cost_usd - spent_cost,
                                    "tokens": b.max_tokens - spent_tokens}}))
            t_a = time.perf_counter()
            await self._execute(g, ctx, n, deadline, emit, rid)
            rs = [ctx.results[x.id] for x in g.nodes if x.id in ctx.results]
            a_cost = sum(r.cost_usd for r in rs)
            a_tokens = sum(r.tokens_in + r.tokens_out for r in rs)
            spent_cost += a_cost
            spent_tokens += a_tokens
            conf = assess(g, ctx.results, profile, threshold)
            ans = ctx.results.get(g.answer_node)
            attempts.append(AttemptRecord(attempt=n, graph=g, results=rs,
                                          answer=str(ans.output) if ans and ans.ok and ans.output else "",
                                          confidence=conf, latency_ms=critical_path_ms(g, ctx.results),
                                          cost_usd=a_cost, tokens=a_tokens))
            tried.append(g.pathway)
            if emit:
                await emit(TraceEvent(type="confidence", request_id=rid,
                                      data={"attempt": n, "report": conf.model_dump()}))
            if req.mode != "adaptive":
                break
            elapsed = profile.estimator_ms + sum(a.latency_ms for a in attempts)   # compute latency
            if conf.passed:
                stop_reason = "confident"
                break
            if len(attempts) > b.max_escalations:
                stop_reason = "max_escalations"
                break
            if elapsed >= b.max_latency_ms:
                stop_reason = "budget_latency"
                break
            if spent_cost >= b.max_cost_usd or spent_tokens >= b.max_tokens:
                stop_reason = "budget_cost"
                break
            failed = conf
            g = self.planner.plan(profile, attempt=n + 1, has_image=bool(req.image_b64),
                                  has_audio=bool(req.audio_b64), lat_left=b.max_latency_ms - elapsed,
                                  cost_left=b.max_cost_usd - spent_cost, exclude=tuple(tried),
                                  min_tier=g.tier, failed=failed)
            if g is None:
                stop_reason = "no_gain"
                break
            if emit:
                await emit(TraceEvent(type="escalate", request_id=rid, data={
                    "from_attempt": n, "reason": conf.reason, "next_pathway": g.pathway}))

        # Final answer: the most confident attempt (ties → the later, more capable one).
        best = max(attempts, key=lambda a: (a.confidence.score, a.attempt)) if attempts else None
        # Reported latency = estimator + sum of attempts' critical paths (queueing excluded).
        total_ms = profile.estimator_ms + sum(a.latency_ms for a in attempts)
        resp = InferenceResponse(
            request_id=rid, answer=best.answer if best else "", profile=profile, attempts=attempts,
            final_confidence=best.confidence.score if best else 0.0, stop_reason=stop_reason,
            total_latency_ms=round(total_ms, 1), total_cost_usd=spent_cost, total_tokens=spent_tokens,
            mode=req.mode)

        # ---- learn: credit the first routing decision with the request-level reward
        if req.mode == "adaptive" and attempts and self.learn:
            quality = ground_truth if ground_truth is not None else attempts[0].confidence.score
            if ground_truth is None and len(attempts) > 1:
                quality = min(quality, 0.5)   # first choice was not enough on its own
            r = LinUCBPolicy.reward(quality, spent_cost, total_ms)
            self.policy.update(attempts[0].graph.pathway, context_vector(profile), r)
            if self.policy.updates % 10 == 0:
                self.policy.save()
                self.cost.save()
        self.stats.record(resp)
        if emit:
            await emit(TraceEvent(type="final", request_id=rid, data={"response": _response_view(resp)}))
        return resp


def _response_view(resp: InferenceResponse) -> dict:
    d = resp.model_dump()
    for a, src in zip(d["attempts"], resp.attempts):
        a["results"] = [_truncate(r) for r in src.results]
    return d
