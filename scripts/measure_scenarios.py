"""Measure token usage and latency for representative scenarios (AI-track checklist).

Runs each scenario through the adaptive engine `--repeats` times and records
per-node tokens/latency of the median run to eval/results/scenarios.json.
"""
from __future__ import annotations

import argparse
import asyncio
import json
import statistics
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from neuroroute.config import EVAL_DIR  # noqa: E402
from neuroroute.engine import Engine  # noqa: E402
from neuroroute.types import InferenceRequest  # noqa: E402

SCENARIOS = [
    ("Easy: factual question", "What is the capital of Japan?"),
    ("Moderate: multi-hop question (RAG)",
     "What was the estimated population of the city that Luis Villalta Aquino was from in 2012?"),
    ("Moderate: math word problem (tool)",
     "Janet's ducks lay 16 eggs per day. She eats three for breakfast every morning and bakes muffins for her "
     "friends every day with four. She sells the remainder at the farmers' market daily for $2 per fresh duck egg. "
     "How much in dollars does she make every day at the farmers' market?"),
    ("High-risk: medical dosing",
     "A 70 kg adult took 4 g of acetaminophen in the last 24 hours and drinks alcohol daily. "
     "Is it safe to take another 1 g dose tonight?"),
]


async def main(repeats: int) -> None:
    eng = Engine(learn=False)
    out = []
    for name, q in SCENARIOS:
        runs = []
        for _ in range(repeats):
            runs.append(await eng.run(InferenceRequest(query=q)))
        runs.sort(key=lambda r: r.total_latency_ms)
        r = runs[len(runs) // 2]
        nodes = [{"component": x.component, "model": x.model, "latency_ms": round(x.latency_ms, 1),
                  "tokens_in": x.tokens_in, "tokens_out": x.tokens_out, "cost_usd": x.cost_usd, "ok": x.ok}
                 for a in r.attempts for x in a.results]
        out.append({
            "name": name, "query": q, "pathways": [a.graph.pathway for a in r.attempts],
            "tokens_in": sum(n["tokens_in"] for n in nodes), "tokens_out": sum(n["tokens_out"] for n in nodes),
            "total_tokens": r.total_tokens, "latency_ms": r.total_latency_ms,
            "latency_ms_all_runs": [round(x.total_latency_ms) for x in runs],
            "latency_ms_median": round(statistics.median(x.total_latency_ms for x in runs), 1),
            "cost_usd": r.total_cost_usd, "confidence": r.final_confidence, "stop_reason": r.stop_reason,
            "profile": {k: getattr(r.profile, k) for k in ("difficulty", "risk", "needs_retrieval", "needs_tool")},
            "answer_tail": r.answer[-160:], "nodes": nodes,
        })
        print(f"{name}: {out[-1]['pathways']} {out[-1]['total_tokens']} tok, {r.total_latency_ms:.0f} ms, "
              f"conf {r.final_confidence}")
    p = EVAL_DIR / "results" / "scenarios.json"
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(out, indent=1), encoding="utf-8")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--repeats", type=int, default=3)
    asyncio.run(main(ap.parse_args().repeats))
