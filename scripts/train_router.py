"""Offline training of NeuroRoute's learned parts on the benchmark *train* split.

For every train item we run several candidate pathways once (counterfactual
exploration), grade each answer against ground truth, and use the outcomes to fit:

1. Router policy (LinUCB): each (context, pathway) gets
   reward = correct - cost/latency penalty.
2. Estimator "small_ok" head: P(the cheapest pathway is correct | features + embedding).
3. Estimator "needs_ret" head: P(retrieval is needed | features + embedding).
4. Confidence calibrator: logistic regression of correctness on the confidence signals.
5. Cost model: per-component latency/cost estimates (updated as a side effect).

Usage: python scripts/train_router.py [--limit N] [--concurrency 2]
Outputs: data/router_policy.json, data/estimator.joblib, data/calibrator.json,
data/cost_model.json, eval/results/training_log.json
"""
from __future__ import annotations

import argparse
import asyncio
import json
import random
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

import numpy as np  # noqa: E402

from eval.graders import grade  # noqa: E402
from neuroroute.config import DATA_DIR, ESTIMATOR_PATH, EVAL_DIR  # noqa: E402
from neuroroute.confidence import CALIBRATOR_PATH  # noqa: E402
from neuroroute.engine import Engine  # noqa: E402
from neuroroute.estimator import feature_vector  # noqa: E402
from neuroroute.policy import LinUCBPolicy, context_vector  # noqa: E402
from neuroroute.types import Budget, InferenceRequest  # noqa: E402


def candidates(eng: Engine, prof, item) -> list[str]:
    el = eng.planner.eligible(prof, has_image=False)
    cheap = [p for p in ("direct_small", "tool_small") if p in el][:1]
    # Always: the cheapest arm (label for small_ok) + the top-3 prior-ranked arms.
    ranked = [r["pathway"] for r in eng.planner.rank(el, prof, 1, False, explore=False)]
    out = list(dict.fromkeys(cheap + ranked[:3]))
    if item["category"] == "retrieval" and "rag_medium" in el and "rag_medium" not in out:
        out.append("rag_medium")
    return out


async def main(limit: int, concurrency: int) -> None:
    items = [json.loads(l) for l in (DATA_DIR / "datasets" / "benchmark.jsonl").read_text(encoding="utf-8").splitlines()]
    items = [i for i in items if i.get("split") == "train"]
    random.Random(7).shuffle(items)
    items = items[:limit] if limit else items
    eng = Engine(learn=False)
    eng.policy.reset()
    sem = asyncio.Semaphore(concurrency)
    log: list[dict] = []
    t_start = time.time()

    async def one(item):
        req = InferenceRequest(query=item["query"], budget=Budget(max_latency_ms=60000, max_cost_usd=1.0))
        prof = eng.estimator.estimate(req)
        for pw in candidates(eng, prof, item):
            async with sem:
                try:
                    resp, g = await eng.run_pathway(InferenceRequest(query=item["query"], budget=req.budget), pw)
                except Exception as e:
                    print("  error", pw, e)
                    continue
            correct = float(grade(item, resp.answer) >= 0.5) if item.get("grader") != "f1" else float(grade(item, resp.answer))
            r = LinUCBPolicy.reward(correct, resp.total_cost_usd, resp.total_latency_ms)
            eng.policy.update(pw, context_vector(prof), r)
            log.append({"id": item["id"], "category": item["category"], "pathway": pw, "correct": correct,
                        "reward": r, "latency_ms": resp.total_latency_ms, "cost_usd": resp.total_cost_usd,
                        "tokens": resp.total_tokens, "signals": resp.attempts[0].confidence.signals,
                        "features": feature_vector(prof).tolist(), "query": item["query"]})
        done = len({x["id"] for x in log})
        print(f"[{done}/{len(items)}] {item['category']:<10} {item['id']}  ({time.time() - t_start:.0f}s)", flush=True)

    await asyncio.gather(*(one(i) for i in items))
    train_secs = time.time() - t_start
    eng.policy.save()
    eng.cost.save()

    # ---- fit estimator heads + calibrator
    from sklearn.linear_model import LogisticRegression
    import joblib
    from neuroroute.embeddings import embed

    t_fit = time.time()
    by_id: dict[str, dict] = {}
    for row in log:
        d = by_id.setdefault(row["id"], {"features": row["features"], "query": row["query"],
                                         "category": row["category"], "small_ok": None})
        if row["pathway"] in ("direct_small", "tool_small"):
            d["small_ok"] = row["correct"] >= 0.5
    rows = [d for d in by_id.values() if d["small_ok"] is not None]
    model = {}
    if len(rows) >= 10 and len({d["small_ok"] for d in rows}) == 2:
        E = embed([d["query"] for d in rows])
        X = np.hstack([np.asarray([d["features"] for d in rows]), E])
        model["small_ok"] = LogisticRegression(C=0.5, max_iter=2000, class_weight="balanced").fit(
            X, [d["small_ok"] for d in rows])
        model["needs_ret"] = LogisticRegression(C=0.5, max_iter=2000, class_weight="balanced").fit(
            X, [d["category"] == "retrieval" for d in rows])
        joblib.dump(model, ESTIMATOR_PATH)
    sig_keys = sorted({k for row in log for k in row["signals"]})
    Xs = np.asarray([[row["signals"].get(k, 0.0) for k in sig_keys] for row in log])
    ys = [row["correct"] >= 0.5 for row in log]
    calib = None
    if len(set(ys)) == 2:
        lr = LogisticRegression(C=1.0, max_iter=2000).fit(Xs, ys)
        calib = {"coef": dict(zip(sig_keys, lr.coef_[0].round(4).tolist())), "intercept": float(lr.intercept_[0])}
        CALIBRATOR_PATH.write_text(json.dumps(calib, indent=1))
    fit_secs = time.time() - t_fit

    out = EVAL_DIR / "results"
    out.mkdir(parents=True, exist_ok=True)
    summary = {"train_items": len(items), "pathway_runs": len(log), "exploration_seconds": round(train_secs, 1),
               "fit_seconds": round(fit_secs, 2), "estimator_trained": bool(model), "calibrator": calib,
               "accuracy_by_pathway": {}}
    for pw in sorted({r["pathway"] for r in log}):
        rs = [r for r in log if r["pathway"] == pw]
        summary["accuracy_by_pathway"][pw] = {"n": len(rs), "accuracy": round(sum(r["correct"] for r in rs) / len(rs), 3),
                                              "avg_latency_ms": round(sum(r["latency_ms"] for r in rs) / len(rs), 1),
                                              "avg_cost_usd": sum(r["cost_usd"] for r in rs) / len(rs)}
    (out / "training_summary.json").write_text(json.dumps(summary, indent=1))
    (out / "training_log.jsonl").write_text("\n".join(json.dumps({k: v for k, v in r.items() if k != "features"})
                                                      for r in log), encoding="utf-8")
    print(json.dumps(summary, indent=1))


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--concurrency", type=int, default=2)
    a = ap.parse_args()
    asyncio.run(main(a.limit, a.concurrency))
