"""Trace-driven replay of NeuroRoute's routing + escalation over *recorded* pathway outcomes.

Every benchmark item was run through three pathways as fixed pipelines:
  direct_small (fixed_small), rag_medium (fixed_rag), direct_large (fixed_large)
and each run's answer, correctness, cost, latency and confidence is recorded. Here the
trained estimator + planner (prior ⊕ LinUCB) picks the first pathway among these three
for each item, then escalates to a more capable recorded pathway while the recorded
confidence is below the threshold. Since every outcome is a real measurement, the replay
is exact for this 3-arm action space, and sweeping the threshold traces NeuroRoute's
cost/accuracy frontier on all 100 test items with no new API calls.

Limitations (stated in the docs): verification/tool pathways aren't in the recorded action
space, so the high-risk "verified only" policy gate is not applied in the replay.

Usage: python -m eval.replay --tag main --limit 100
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from eval.run_benchmark import load_items  # noqa: E402
from eval.summarize import RESULTS, load_rows, stats  # noqa: E402

ARMS = {"direct_small": "fixed_small", "rag_medium": "fixed_rag", "direct_large": "fixed_large"}
TIER = {"direct_small": 0, "rag_medium": 1, "direct_large": 2}


def replay(tag: str, limit: int, thresholds: list[float]) -> dict:
    from neuroroute.engine import Engine
    from neuroroute.types import InferenceRequest

    eng = Engine(learn=False)
    d = RESULTS / tag
    rec = {arm: {r["id"]: r for r in load_rows(d / f"{mode}.jsonl")} for arm, mode in ARMS.items()}
    items = [i for i in load_items("test", None, limit) if all(i["id"] in rec[a] for a in ARMS)]
    # Rank the three recorded arms per item with the trained planner (prior + bandit), once.
    ranked: dict[str, list[str]] = {}
    for it in items:
        prof = eng.estimator.estimate(InferenceRequest(query=it["query"]))
        rows = eng.planner.rank(list(ARMS), prof, 1, False, explore=False)
        ranked[it["id"]] = [r["pathway"] for r in rows]

    out = {"n_items": len(items), "points": []}
    for th in thresholds:
        res_rows = []
        first_counts: dict[str, int] = {}
        for it in items:
            order = ranked[it["id"]]
            arm = order[0]
            first_counts[arm] = first_counts.get(arm, 0) + 1
            tried, cost, lat, tok = [], 0.0, 0.0, 0
            while True:
                r = rec[arm][it["id"]]
                tried.append((arm, r))
                cost += r["cost_usd"]
                lat += r["latency_ms"]
                tok += r["tokens"]
                if (r.get("confidence") or 0) >= th:
                    break
                nxt = [a for a in order if TIER[a] > TIER[arm] and a not in [t[0] for t in tried]]
                if not nxt or len(tried) > 2:
                    break
                arm = nxt[0]
            best = max(tried, key=lambda t: ((t[1].get("confidence") or 0), TIER[t[0]]))[1]
            res_rows.append({"id": it["id"], "category": it["category"], "correct": best["correct"],
                             "latency_ms": lat, "cost_usd": cost, "tokens": tok,
                             "n_attempts": len(tried), "error": None})
        s = stats(res_rows)
        per = {c: stats([r for r in res_rows if r["category"] == c]) for c in sorted({r["category"] for r in res_rows})}
        out["points"].append({"threshold": th, "overall": s, "per_category": per, "first_choice": first_counts})
    for m in ARMS.values():
        out[m] = stats([rec[[a for a, mm in ARMS.items() if mm == m][0]][i["id"]] for i in items])
    (d / "replay.json").write_text(json.dumps(out, indent=1), encoding="utf-8")
    return out


def plot(out: dict, tag: str) -> Path:
    import matplotlib.pyplot as plt
    fig, ax = plt.subplots(figsize=(16, 9))
    pts = out["points"]
    xs = [p["overall"]["avg_cost_usd"] * 1e6 for p in pts]
    ys = [100 * p["overall"]["accuracy"] for p in pts]
    ax.plot(xs, ys, "-o", color="#6D28D9", lw=3, ms=11, label="NeuroRoute (replayed router, threshold sweep)", zorder=3)
    for p, x, y in zip(pts, xs, ys):
        ax.annotate(f"τ={p['threshold']:.2f}", (x, y), textcoords="offset points", xytext=(8, -18), fontsize=13,
                    color="#6D28D9")
    for m, c, lab in [("fixed_small", "#9CA3AF", "Fixed small"), ("fixed_rag", "#6B7280", "Fixed RAG + medium"),
                      ("fixed_large", "#374151", "Fixed large")]:
        s = out[m]
        ax.scatter(s["avg_cost_usd"] * 1e6, 100 * s["accuracy"], s=420, color=c, zorder=4)
        ax.annotate(lab, (s["avg_cost_usd"] * 1e6, 100 * s["accuracy"]), textcoords="offset points",
                    xytext=(12, 8), fontsize=15)
    ax.set_xlabel("Average cost per request (µ$, reference list prices)", fontsize=17)
    ax.set_ylabel("Accuracy (%)", fontsize=17)
    ax.set_title(f"Cost/accuracy frontier: replay on {out['n_items']} held-out items (recorded outcomes)",
                 loc="left", fontsize=21, fontweight="bold")
    ax.grid(alpha=0.25)
    ax.spines[["top", "right"]].set_visible(False)
    ax.legend(loc="lower right", fontsize=14)
    path = RESULTS / tag / "figures" / "replay_frontier.png"
    path.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(path, dpi=200, bbox_inches="tight")
    return path


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--tag", default="main")
    ap.add_argument("--limit", type=int, default=100)
    a = ap.parse_args()
    o = replay(a.tag, a.limit, [0.5, 0.6, 0.65, 0.7, 0.75, 0.8, 0.85, 0.9, 0.95])
    print(f"n={o['n_items']}")
    for m in ARMS.values():
        print(f"{m:<14} acc {o[m]['accuracy']:.3f} cost {o[m]['avg_cost_usd'] * 1e6:6.1f}u lat {o[m]['avg_latency_ms']:6.0f}")
    for p in o["points"]:
        s = p["overall"]
        print(f"tau={p['threshold']:.2f} acc {s['accuracy']:.3f} cost {s['avg_cost_usd'] * 1e6:6.1f}u "
              f"lat {s['avg_latency_ms']:6.0f} esc {s['escalation_rate']:.2f} first {p['first_choice']}")
    print(plot(o, a.tag))
