"""Summarise eval/results/<tag>/*.jsonl -> summary.json. Usage: python -m eval.summarize --tag NAME"""
from __future__ import annotations

import argparse
import json
import shutil
from pathlib import Path

import numpy as np

RESULTS = Path(__file__).resolve().parent / "results"
MODE_ORDER = ["adaptive", "fixed_small", "fixed_large", "fixed_rag", "fixed_ensemble"]


def load_rows(path: Path) -> list[dict]:
    rows = []
    if path.exists():
        for l in path.read_text(encoding="utf-8").splitlines():
            if l.strip():
                rows.append(json.loads(l))
    return rows


def stats(rows: list[dict]) -> dict:
    n = len(rows)
    if n == 0:
        return {"n": 0}
    lat = np.array([r.get("latency_ms", 0) or 0 for r in rows], float)
    cost = np.array([r.get("cost_usd", 0) or 0 for r in rows], float)
    tok = np.array([r.get("tokens", 0) or 0 for r in rows], float)
    return {
        "n": n,
        "accuracy": float(np.mean([1.0 if r.get("correct") else 0.0 for r in rows])),
        "avg_latency_ms": float(lat.mean()),
        "p50_latency_ms": float(np.percentile(lat, 50)),
        "p95_latency_ms": float(np.percentile(lat, 95)),
        "avg_cost_usd": float(cost.mean()),
        "total_cost_usd": float(cost.sum()),
        "avg_tokens": float(tok.mean()),
        "escalation_rate": float(np.mean([(r.get("n_attempts") or 0) > 1 for r in rows])),
        "error_rate": float(np.mean([bool(r.get("error")) for r in rows])),
    }


def mode_summary(rows: list[dict], mode: str) -> dict:
    out = {"overall": stats(rows), "per_category": {}}
    for c in sorted({r["category"] for r in rows}):
        out["per_category"][c] = stats([r for r in rows if r["category"] == c])
    if mode == "adaptive":
        pc: dict[str, int] = {}
        for r in rows:
            for p in r.get("pathways") or []:
                pc[p] = pc.get(p, 0) + 1
        out["pathway_counts"] = dict(sorted(pc.items(), key=lambda kv: -kv[1]))
    return out


def _red(base, new):
    return None if not base else 100.0 * (base - new) / base


def compare(a: dict, b: dict) -> dict:
    """adaptive (a) vs fixed (b); reductions positive = adaptive cheaper/faster."""
    return {
        "accuracy_delta_points": 100.0 * (a.get("accuracy", 0) - b.get("accuracy", 0)),
        "cost_reduction_pct": _red(b.get("avg_cost_usd"), a.get("avg_cost_usd", 0)),
        "latency_reduction_pct": _red(b.get("avg_latency_ms"), a.get("avg_latency_ms", 0)),
        "tokens_reduction_pct": _red(b.get("avg_tokens"), a.get("avg_tokens", 0)),
    }


def summarize(tag: str) -> dict:
    d = RESULTS / tag
    summary: dict = {"tag": tag, "modes": {}}
    for mode in MODE_ORDER:
        rows = load_rows(d / f"{mode}.jsonl")
        if rows:
            summary["modes"][mode] = mode_summary(rows, mode)
    if "adaptive" in summary["modes"]:
        a = summary["modes"]["adaptive"]
        comp = {}
        for m, s in summary["modes"].items():
            if m == "adaptive":
                continue
            entry = {"overall": compare(a["overall"], s["overall"]), "per_category": {}}
            for c, st in s["per_category"].items():
                if c in a["per_category"]:
                    entry["per_category"][c] = compare(a["per_category"][c], st)
            comp[f"adaptive_vs_{m}"] = entry
        summary["comparison"] = comp
    d.mkdir(parents=True, exist_ok=True)
    (d / "summary.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")
    shutil.copyfile(d / "summary.json", RESULTS / "summary.json")
    return summary


def print_table(summary: dict) -> None:
    print(f"{'mode':16s}{'n':>5s}{'acc':>8s}{'lat ms':>9s}{'cost $':>10s}{'tokens':>8s}{'esc':>6s}")
    for m, s in summary["modes"].items():
        o = s["overall"]
        print(f"{m:16s}{o['n']:5d}{o['accuracy']:8.3f}{o['avg_latency_ms']:9.0f}"
              f"{o['avg_cost_usd']:10.5f}{o['avg_tokens']:8.0f}{o['escalation_rate']:6.2f}")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--tag", required=True)
    a = ap.parse_args()
    print_table(summarize(a.tag))
