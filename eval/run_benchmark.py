"""Run benchmark through the Engine. Usage:
python -m eval.run_benchmark --modes adaptive,fixed_small --split test --limit 20 --tag demo
"""
from __future__ import annotations

import argparse
import asyncio
import json
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from eval.graders import grade  # noqa: E402
from eval.summarize import MODE_ORDER, print_table, summarize  # noqa: E402
from neuroroute.types import Budget  # noqa: E402

# Named operating points of the adaptive engine (budget/confidence knobs).
OPERATING_POINTS = {"adaptive_eco": {"target_confidence": 0.6, "max_escalations": 1}}

RESULTS = Path(__file__).resolve().parent / "results"
DATA = ROOT / "data" / "datasets" / "benchmark.jsonl"


def load_items(split=None, categories=None, limit=None, path: Path = DATA) -> list[dict]:
    items = [json.loads(l) for l in path.read_text(encoding="utf-8").splitlines() if l.strip()]
    if split and split != "all":
        items = [i for i in items if i.get("split") == split]
    if categories:
        items = [i for i in items if i["category"] in categories]
    if limit:
        # take up to `limit` per category-balanced round robin so small limits still cover everything
        by: dict[str, list] = {}
        for i in items:
            by.setdefault(i["category"], []).append(i)
        out, k = [], 0
        while len(out) < limit and any(by.values()):
            for c in list(by):
                if by[c] and len(out) < limit:
                    out.append(by[c].pop(0))
            k += 1
        items = out
    return items


async def run_item(engine, item: dict, mode: str) -> dict:
    from neuroroute.types import InferenceRequest
    row = {"id": item["id"], "category": item["category"], "split": item.get("split"), "correct": 0,
           "prediction": "", "latency_ms": 0.0, "cost_usd": 0.0, "tokens": 0, "pathways": [],
           "n_attempts": 0, "confidence": None, "stop_reason": None, "error": None}
    t0 = time.perf_counter()
    try:
        if mode in OPERATING_POINTS:   # adaptive engine at a different operating point
            req = InferenceRequest(query=item["query"], mode="adaptive", budget=Budget(**OPERATING_POINTS[mode]))
        else:
            req = InferenceRequest(query=item["query"], mode=mode)
        resp = await engine.run(req, emit=None)
        pred = resp.answer or ""
        row.update(
            correct=int(grade(item, pred) >= 1.0 if item.get("grader") != "f1" else grade(item, pred) >= 0.5),
            prediction=pred[:300], latency_ms=float(resp.total_latency_ms), cost_usd=float(resp.total_cost_usd),
            tokens=int(resp.total_tokens), pathways=[a.graph.pathway for a in resp.attempts],
            n_attempts=len(resp.attempts), confidence=float(resp.final_confidence), stop_reason=resp.stop_reason)
        if not pred.strip():
            errs = [f"{x.component}: {x.error}" for a in resp.attempts for x in a.results if not x.ok]
            row["error"] = ("empty answer; " + "; ".join(errs))[:300]
    except Exception as e:  # noqa: BLE001
        row["error"] = f"{type(e).__name__}: {e}"[:300]
        row["latency_ms"] = (time.perf_counter() - t0) * 1000
    return row


async def run_mode(engine, items, mode, out_path: Path, concurrency=2, progress=True) -> None:
    out_path.parent.mkdir(parents=True, exist_ok=True)
    done = set()
    if out_path.exists():
        for l in out_path.read_text(encoding="utf-8").splitlines():
            if l.strip():
                try:
                    done.add(json.loads(l)["id"])
                except Exception:  # noqa: BLE001
                    pass
    todo = [i for i in items if i["id"] not in done]
    total, count, correct = len(items), len(done), 0
    sem, lock = asyncio.Semaphore(concurrency), asyncio.Lock()
    f = open(out_path, "a", encoding="utf-8")

    async def worker(item):
        nonlocal count, correct
        async with sem:
            row = await run_item(engine, item, mode)
        async with lock:
            f.write(json.dumps(row, ensure_ascii=False) + "\n")
            f.flush()
            count += 1
            correct += row["correct"]
            if progress:
                print(f"\r[{mode}] {count}/{total} (this run acc {correct}/{count - len(done)})", end="", flush=True)

    try:
        await asyncio.gather(*(worker(i) for i in todo))
    finally:
        f.close()
    if progress:
        print()


async def main_async(args, engine=None):
    if engine is None:
        from neuroroute.engine import Engine
        engine = Engine(learn=False)   # frozen policy for evaluation
    modes = [m.strip() for m in args.modes.split(",") if m.strip()]
    cats = [c.strip() for c in args.categories.split(",")] if args.categories else None
    items = load_items(args.split, cats, args.limit, Path(args.data))
    print(f"{len(items)} items, modes={modes}, tag={args.tag}")
    for mode in modes:
        await run_mode(engine, items, mode, RESULTS / args.tag / f"{mode}.jsonl", args.concurrency)
    s = summarize(args.tag, args.limit, args.split)
    print_table(s)
    return s


def parse(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--modes", default=",".join(MODE_ORDER))
    ap.add_argument("--split", default="test")
    ap.add_argument("--limit", type=int, default=None)
    ap.add_argument("--categories", default=None)
    ap.add_argument("--concurrency", type=int, default=2)
    ap.add_argument("--tag", default="run")
    ap.add_argument("--data", default=str(DATA))
    return ap.parse_args(argv)


if __name__ == "__main__":
    asyncio.run(main_async(parse()))
