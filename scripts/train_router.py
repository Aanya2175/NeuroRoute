"""Offline training of NeuroRoute's learned parts on the benchmark *train* split.

For every train item we run several candidate pathways once (counterfactual
exploration), grade each answer against ground truth, and use the outcomes to fit,
in this order:

1. Estimator heads: P(the cheapest pathway is correct) and P(retrieval needed), from
   lexical features + bge-small embedding (logistic regression).
2. Confidence calibrator: logistic regression of correctness on the confidence signals.
3. Router policy (LinUCB): each (context, pathway) gets
   reward = correct - cost/latency penalty. The context is computed with the *trained*
   estimator, exactly as it will be at serving time.
4. Cost model: per-component latency/cost estimates (updated as a side effect).

Runs where the answer node failed for infrastructure reasons (free-tier rate limits)
are retried, and never counted as wrong answers.

Usage:
  python scripts/train_router.py --limit 60            # full exploration + fit
  python scripts/train_router.py --repair              # re-run failed runs in the existing log, then refit
  python scripts/train_router.py --fit-only            # refit from the existing log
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
from neuroroute.scoring.confidence import CALIBRATOR_PATH  # noqa: E402
from neuroroute.engine import Engine  # noqa: E402
from neuroroute.routing.estimator import feature_vector, heuristic_profile  # noqa: E402
from neuroroute.routing.policy import LinUCBPolicy, context_vector  # noqa: E402
from neuroroute.types import Budget, InferenceRequest  # noqa: E402

OUT = EVAL_DIR / "results"
LOG = OUT / "training_log.jsonl"
BUDGET = Budget(max_latency_ms=60000, max_cost_usd=1.0)


def load_items(limit: int) -> list[dict]:
    items = [json.loads(l) for l in (DATA_DIR / "datasets" / "benchmark.jsonl").read_text(encoding="utf-8").splitlines()]
    items = [i for i in items if i.get("split") == "train"]
    random.Random(7).shuffle(items)
    return items[:limit] if limit else items


def candidates(eng: Engine, prof, item) -> list[str]:
    el = eng.planner.eligible(prof, has_image=False)
    cheap = [p for p in ("direct_small", "tool_small") if p in el][:1]
    ranked = [r["pathway"] for r in eng.planner.rank(el, prof, 1, False, explore=False)]
    out = list(dict.fromkeys(cheap + ranked[:3]))
    if item["category"] == "retrieval" and "rag_medium" in el and "rag_medium" not in out:
        out.append("rag_medium")
    return out


async def run_one(eng: Engine, item: dict, pw: str, tries: int = 3) -> dict | None:
    for _ in range(tries):
        try:
            resp, _ = await eng.run_pathway(InferenceRequest(query=item["query"], budget=BUDGET), pw)
        except Exception as e:  # noqa: BLE001
            print("  error", pw, e)
            continue
        sig = resp.attempts[0].confidence.signals
        if "answer_ok" in sig:          # infrastructure failure (rate limit etc.): retry, never score it
            await asyncio.sleep(5)
            continue
        g = grade(item, resp.answer)
        correct = float(g >= 0.5) if item.get("grader") == "f1" else float(g >= 1.0)
        return {"id": item["id"], "category": item["category"], "pathway": pw, "correct": correct,
                "latency_ms": resp.total_latency_ms, "cost_usd": resp.total_cost_usd, "tokens": resp.total_tokens,
                "signals": sig, "query": item["query"]}
    return None


async def explore(eng: Engine, jobs: list[tuple[dict, str]], concurrency: int) -> list[dict]:
    sem = asyncio.Semaphore(concurrency)
    out: list[dict] = []
    t0 = time.time()

    async def go(item, pw):
        async with sem:
            row = await run_one(eng, item, pw)
        if row:
            out.append(row)
        print(f"[{len(out)}/{len(jobs)}] {pw:<18} {item['id']:<16} ok={row is not None} ({time.time() - t0:.0f}s)",
              flush=True)

    await asyncio.gather(*(go(i, p) for i, p in jobs))
    return out


def fit(eng: Engine, log: list[dict]) -> dict:
    from sklearn.linear_model import LogisticRegression
    import joblib
    from neuroroute.runtime.embeddings import embed

    t_fit = time.time()
    log = [r for r in log if "answer_ok" not in r["signals"]]
    # 1. estimator heads (heuristic features + embedding)
    by_id: dict[str, dict] = {}
    for row in log:
        d = by_id.setdefault(row["id"], {"query": row["query"], "category": row["category"], "small_ok": None})
        if row["pathway"] in ("direct_small", "tool_small"):
            d["small_ok"] = row["correct"] >= 0.5
    rows = [d for d in by_id.values() if d["small_ok"] is not None]
    model = {}
    if len(rows) >= 10 and len({d["small_ok"] for d in rows}) == 2:
        F = np.asarray([feature_vector(heuristic_profile(InferenceRequest(query=d["query"]))) for d in rows])
        X = np.hstack([F, embed([d["query"] for d in rows])])
        model["small_ok"] = LogisticRegression(C=0.5, max_iter=2000, class_weight="balanced").fit(
            X, [d["small_ok"] for d in rows])
        model["needs_ret"] = LogisticRegression(C=0.5, max_iter=2000, class_weight="balanced").fit(
            X, [d["category"] == "retrieval" for d in rows])
        joblib.dump(model, ESTIMATOR_PATH)
        eng.estimator.reload()
    # 2. calibrator
    sig_keys = sorted({k for row in log for k in row["signals"]})
    Xs = np.asarray([[row["signals"].get(k, 0.0) for k in sig_keys] for row in log])
    ys = [row["correct"] >= 0.5 for row in log]
    calib = None
    if len(set(ys)) == 2:
        lr = LogisticRegression(C=1.0, max_iter=2000).fit(Xs, ys)
        calib = {"coef": dict(zip(sig_keys, lr.coef_[0].round(4).tolist())), "intercept": float(lr.intercept_[0])}
        CALIBRATOR_PATH.write_text(json.dumps(calib, indent=1))
    # 3. bandit, with serving-time (learned) contexts
    eng.policy.reset()
    ctx_cache: dict[str, np.ndarray] = {}
    for row in log:
        if row["query"] not in ctx_cache:
            ctx_cache[row["query"]] = context_vector(eng.estimator.estimate(InferenceRequest(query=row["query"])))
        row["reward"] = LinUCBPolicy.reward(row["correct"], row["cost_usd"], row["latency_ms"])
        eng.policy.update(row["pathway"], ctx_cache[row["query"]], row["reward"])
    eng.policy.save()
    eng.cost.save()
    return {"fit_seconds": round(time.time() - t_fit, 2), "estimator_trained": bool(model), "calibrator": calib,
            "valid_runs": len(log)}


def summarize(log: list[dict], n_items: int, explore_secs: float, fit_info: dict) -> dict:
    log = [r for r in log if "answer_ok" not in r["signals"]]
    s = {"train_items": n_items, "pathway_runs": len(log), "exploration_seconds": round(explore_secs, 1), **fit_info,
         "accuracy_by_pathway": {}}
    for pw in sorted({r["pathway"] for r in log}):
        rs = [r for r in log if r["pathway"] == pw]
        s["accuracy_by_pathway"][pw] = {"n": len(rs), "accuracy": round(sum(r["correct"] for r in rs) / len(rs), 3),
                                        "avg_latency_ms": round(sum(r["latency_ms"] for r in rs) / len(rs), 1),
                                        "avg_cost_usd": sum(r["cost_usd"] for r in rs) / len(rs)}
    return s


async def main(a) -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    eng = Engine(learn=False)
    prev = json.loads((OUT / "training_summary.json").read_text()) if (OUT / "training_summary.json").exists() else {}
    if a.repair or a.fit_only:
        log = [json.loads(l) for l in LOG.read_text(encoding="utf-8").splitlines() if l.strip()]
        items = {i["id"]: i for i in load_items(0)}
        good = [r for r in log if "answer_ok" not in r["signals"]]
        bad = [r for r in log if "answer_ok" in r["signals"]]
        t0 = time.time()
        if a.repair and bad:
            print(f"re-running {len(bad)} failed runs")
            good += await explore(eng, [(items[r["id"]], r["pathway"]) for r in bad], a.concurrency)
        log = good
        n_items = len({r["id"] for r in log})
        explore_secs = prev.get("exploration_seconds", 0) + (time.time() - t0)
    else:
        items = load_items(a.limit)
        jobs = []
        for it in items:
            prof = eng.estimator.estimate(InferenceRequest(query=it["query"]))
            jobs += [(it, pw) for pw in candidates(eng, prof, it)]
        t0 = time.time()
        log = await explore(eng, jobs, a.concurrency)
        explore_secs, n_items = time.time() - t0, len(items)
    LOG.write_text("\n".join(json.dumps(r) for r in log), encoding="utf-8")
    summary = summarize(log, n_items, explore_secs, fit(eng, log))
    (OUT / "training_summary.json").write_text(json.dumps(summary, indent=1))
    print(json.dumps({k: v for k, v in summary.items() if k != "calibrator"}, indent=1))


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--concurrency", type=int, default=2)
    ap.add_argument("--repair", action="store_true")
    ap.add_argument("--fit-only", action="store_true")
    asyncio.run(main(ap.parse_args()))
