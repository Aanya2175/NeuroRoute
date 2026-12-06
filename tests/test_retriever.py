import json
import random
import time

import numpy as np
import pytest

from neuroroute.config import DATA_DIR, INDEX_DIR
from neuroroute.runtime.embeddings import embed, embed_one


def test_embed_shape_and_norm():
    v = embed(["hello world", "another sentence", "third"])
    assert v.shape == (3, 384) and v.dtype == np.float32
    assert np.allclose(np.linalg.norm(v, axis=1), 1.0, atol=1e-3)
    assert embed_one("x").shape == (384,)


def test_hotpot_recall_at_4():
    if not (INDEX_DIR / "faiss.index").exists():
        pytest.skip("index not built")
    from neuroroute.components.retriever import search
    qs = [json.loads(l) for l in open(DATA_DIR / "datasets" / "hotpotqa.jsonl", encoding="utf-8")]
    train = [q for q in qs if q["split"] == "train"]
    sample = random.Random(1).sample(train, 10)
    # gold titles are recovered by re-reading the dataset's supporting_facts
    from datasets import load_dataset
    try:
        ds = load_dataset("hotpot_qa", "distractor", split="validation")
    except Exception:
        ds = load_dataset("hotpotqa/hotpot_qa", "distractor", split="validation")
    by_q = {r["question"]: set(r["supporting_facts"]["title"]) for r in ds if r["question"] in {q["query"] for q in sample}}
    hits = 0
    lat = []
    for q in sample:
        t = time.perf_counter()
        res = search(q["query"], 4)
        lat.append((time.perf_counter() - t) * 1000)
        if {h["title"] for h in res} & by_q[q["query"]]:
            hits += 1
    print(f"recall@4 (any gold title) = {hits}/10, avg latency {np.mean(lat):.1f} ms")
    assert hits >= 6
