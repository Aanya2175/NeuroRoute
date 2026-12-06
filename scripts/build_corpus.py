"""Build the HotpotQA eval set + FAISS retrieval index.

Source: HotpotQA (distractor, validation), CC BY-SA 4.0.
"""
from __future__ import annotations

import json
import random
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import faiss  # noqa: E402
from datasets import load_dataset  # noqa: E402

from neuroroute.config import DATA_DIR, EMBED_MODEL, INDEX_DIR  # noqa: E402
from neuroroute.runtime.embeddings import embed  # noqa: E402

SEED, N_Q, N_DISTRACT = 7, 150, 350
N_DISTRACT_USED = 100  # distractor questions whose paragraphs enter the corpus (CPU embedding budget)


def main() -> None:
    t0 = time.time()
    try:
        ds = load_dataset("hotpot_qa", "distractor", split="validation")
        src = "hotpot_qa/distractor"
    except Exception as e:
        print("hotpot_qa failed:", e, "-> trying hotpotqa/hotpot_qa")
        try:
            ds = load_dataset("hotpotqa/hotpot_qa", "distractor", split="validation")
        except Exception as e2:
            print("failed:", e2, "-> direct parquet download")
            from huggingface_hub import hf_hub_download
            fp = hf_hub_download("hotpotqa/hotpot_qa", "distractor/validation-00000-of-00001.parquet",
                                 repo_type="dataset")
            ds = load_dataset("parquet", data_files={"validation": fp}, split="validation")
        src = "hotpotqa/hotpot_qa/distractor"
    rng = random.Random(SEED)
    idx = rng.sample(range(len(ds)), N_Q + N_DISTRACT)
    main_idx, extra_idx = idx[:N_Q], idx[N_Q:N_Q + N_DISTRACT_USED]
    split_ids = list(range(N_Q))
    rng.shuffle(split_ids)
    train = set(split_ids[: int(0.4 * N_Q)])

    (DATA_DIR / "datasets").mkdir(parents=True, exist_ok=True)
    INDEX_DIR.mkdir(parents=True, exist_ok=True)
    types = {}
    with open(DATA_DIR / "datasets" / "hotpotqa.jsonl", "w", encoding="utf-8") as f:
        for n, i in enumerate(main_idx):
            r = ds[i]
            types[r.get("type")] = types.get(r.get("type"), 0) + 1
            f.write(json.dumps({"id": f"hotpot_{n}", "category": "retrieval", "query": r["question"],
                                "answer": r["answer"], "grader": "f1",
                                "split": "train" if n in train else "test"}) + "\n")

    passages: dict[str, dict] = {}
    for i in main_idx + extra_idx:
        ctx = ds[i]["context"]
        for title, sents in zip(ctx["title"], ctx["sentences"]):
            if title not in passages:
                passages[title] = {"id": f"p{len(passages)}", "title": title,
                                   "text": title + ". " + "".join(sents).strip()}
    plist = list(passages.values())
    print(f"{len(plist)} passages; embedding...")
    vecs = embed([p["text"][:800] for p in plist])  # text already starts with the title
    index = faiss.IndexFlatIP(vecs.shape[1])
    index.add(vecs)
    faiss.write_index(index, str(INDEX_DIR / "faiss.index"))
    with open(INDEX_DIR / "passages.jsonl", "w", encoding="utf-8") as f:
        for p in plist:
            f.write(json.dumps(p) + "\n")
    secs = round(time.time() - t0, 1)
    meta = {"embed_model": EMBED_MODEL, "dim": int(vecs.shape[1]), "n_passages": len(plist),
            "build_seconds": secs, "source": f"HotpotQA {src} validation",
            "licence": "CC BY-SA 4.0", "seed": SEED}
    (INDEX_DIR / "meta.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
    print(meta, "question types:", types)


if __name__ == "__main__":
    main()
