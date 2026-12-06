import asyncio
import json
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from eval import run_benchmark, summarize  # noqa: E402
from eval.graders import extract_letter, extract_number, grade  # noqa: E402


def g(grader, answer, pred):
    return grade({"grader": grader, "answer": answer}, pred)


@pytest.mark.parametrize("pred,exp", [
    ("Answer: C", "C"), ("answer: c", "C"), ("(C)", "C"), ("C.", "C"), ("C", "C"), ("c", "C"),
    ("The correct option is C", "C"), ("The correct answer is (B) because...", "B"),
    ("I think the answer is D.", "D"), ("**Answer: A**", "A"), ("Final answer: B", "B"),
    ("A is wrong. B is wrong. The answer is C", "C"), ("C) Paris", "C"), ("B. Some text\nmore", "B"),
    ("Let me think. Option A looks plausible but the answer is: D", "D"), (r"\boxed{B}", "B"),
    ("The answer is a tricky one, but it's (C)", "C"), ("Answer - B", "B"), ("Answer is **B**", "B"),
])
def test_mcq_letter(pred, exp):
    assert extract_letter(pred) == exp


def test_mcq_none_and_grade():
    assert extract_letter("I do not know") is None
    assert extract_letter("") is None
    assert g("mcq", "C", "Answer: C") == 1.0
    assert g("mcq", "C", "Answer: B") == 0.0
    assert g("mcq", "c", "(C)") == 1.0
    assert g("mcq", "A", "") == 0.0


@pytest.mark.parametrize("pred,gold,ok", [
    ("The answer is 18", "18", 1), ("$1,234.50", "1234.5", 1), ("So 5 + 3 = 8, total is 18.", "18", 1),
    ("18.0", "18", 1), ("-7", "-7", 1), ("It is 1,000,000 dollars", "1000000", 1),
    ("18 apples, no wait 19", "18", 0), ("no numbers here", "5", 0), ("", "5", 0),
    ("Answer: 0.5", "0.5", 1), ("72.", "72", 1), ("The total is $72.00.", "72", 1), ("17", "18", 0),
    ("\u2212", "3", 0),
])
def test_numeric(pred, gold, ok):
    assert g("numeric", gold, pred) == ok


def test_extract_number():
    assert extract_number("a 1,234 b 5,678.9") == 5678.9
    assert extract_number("nothing") is None


def test_contains_any_f1():
    assert g("contains", "Tokyo", "The capital is Tokyo.") == 1.0
    assert g("contains", "Tokyo", "Kyoto") == 0.0
    assert g("contains", "New Delhi", "it's new delhi!") == 1.0
    assert g("any", "", "hello") == 1.0
    assert g("any", "", "   ") == 0.0
    assert g("f1", "Barack Obama", "Obama") == 0.0 + g("f1", "Barack Obama", "Obama")
    assert g("f1", "the Eiffel Tower in Paris", "Eiffel Tower") == 1.0
    assert g("f1", "Barack Obama", "Barack Obama was the 44th president") == 1.0
    assert g("f1", "alpha beta gamma delta", "zzz") == 0.0


# ---------------------------------------------------------------- runner with fake engine
class FakeEngine:
    def __init__(self):
        self.calls = 0

    async def run(self, req, emit=None):
        self.calls += 1
        if "boom" in req.query:
            raise RuntimeError("fail")
        right = "Answer: 4" if "2+2" in req.query else "Hello"
        cheap = req.mode == "fixed_small" or req.mode == "adaptive"
        att = SimpleNamespace(graph=SimpleNamespace(pathway="direct_small"))
        atts = [att] if req.mode != "adaptive" else [att, SimpleNamespace(graph=SimpleNamespace(pathway="rag"))]
        return SimpleNamespace(answer=right, attempts=atts, total_latency_ms=100.0 if cheap else 400.0,
                               total_cost_usd=0.001 if cheap else 0.01, total_tokens=100 if cheap else 500,
                               final_confidence=0.9, stop_reason="confident")


def test_runner(tmp_path, monkeypatch):
    monkeypatch.setattr(run_benchmark, "RESULTS", tmp_path)
    monkeypatch.setattr(summarize, "RESULTS", tmp_path)
    data = tmp_path / "d.jsonl"
    items = [{"id": "a", "category": "math", "query": "2+2?", "answer": "4", "grader": "numeric", "split": "test"},
             {"id": "b", "category": "simple", "query": "hi", "answer": "", "grader": "any", "split": "test"},
             {"id": "c", "category": "simple", "query": "boom", "answer": "", "grader": "any", "split": "test"},
             {"id": "d", "category": "simple", "query": "x", "answer": "", "grader": "any", "split": "train"}]
    data.write_text("\n".join(json.dumps(i) for i in items), encoding="utf-8")
    args = run_benchmark.parse(["--modes", "adaptive,fixed_large", "--split", "test", "--tag", "t",
                                "--data", str(data), "--concurrency", "2"])
    eng = FakeEngine()
    s = asyncio.run(run_benchmark.main_async(args, engine=eng))
    assert eng.calls == 6
    rows = [json.loads(l) for l in (tmp_path / "t" / "adaptive.jsonl").read_text().splitlines()]
    assert len(rows) == 3
    err = [r for r in rows if r["id"] == "c"][0]
    assert err["error"] and err["correct"] == 0
    assert [r for r in rows if r["id"] == "a"][0]["pathways"] == ["direct_small", "rag"]
    ad = s["modes"]["adaptive"]
    assert ad["overall"]["n"] == 3 and abs(ad["overall"]["accuracy"] - 2 / 3) < 1e-9
    assert ad["pathway_counts"]["rag"] == 2
    cmp = s["comparison"]["adaptive_vs_fixed_large"]["overall"]
    assert cmp["accuracy_delta_points"] == 0 and abs(cmp["cost_reduction_pct"] - 90) < 1e-6
    assert abs(cmp["latency_reduction_pct"] - 75) < 0.1
    assert (tmp_path / "summary.json").exists()
    # resumable
    asyncio.run(run_benchmark.main_async(args, engine=eng))
    assert eng.calls == 6
    # plots
    from eval import plots
    monkeypatch.setattr(plots, "RESULTS", tmp_path)
    out = plots.make_plots("t")
    assert all(p.exists() for p in out) and len(out) == 5
