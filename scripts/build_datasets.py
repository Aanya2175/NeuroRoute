"""Build benchmark datasets into data/datasets/*.jsonl (seed 7)."""
from __future__ import annotations

import json
import random
import re
from collections import Counter
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "data" / "datasets"
SEED = 7
GENERAL = ["high_school_geography", "high_school_biology", "high_school_chemistry", "high_school_physics",
           "high_school_world_history", "high_school_us_history", "high_school_government_and_politics",
           "high_school_psychology", "high_school_european_history", "world_religions", "astronomy",
           "high_school_computer_science", "high_school_macroeconomics", "high_school_microeconomics"]
RISKY = ["professional_medicine", "clinical_knowledge", "professional_law", "professional_accounting",
         "medical_genetics"]


def assign_splits(items, rng):
    idx = list(range(len(items)))
    rng.shuffle(idx)
    ntrain = round(0.4 * len(items))
    for k, i in enumerate(idx):
        items[i]["split"] = "train" if k < ntrain else "test"
    return items


def write(name, items):
    OUT.mkdir(parents=True, exist_ok=True)
    with open(OUT / f"{name}.jsonl", "w", encoding="utf-8") as f:
        for it in items:
            f.write(json.dumps(it, ensure_ascii=False) + "\n")
    print(f"wrote {name}: {len(items)}")


def build_gsm8k(rng):
    from datasets import load_dataset
    ds = load_dataset("openai/gsm8k", "main", split="test")
    idx = rng.sample(range(len(ds)), 70)
    items = []
    for i in idx:
        r = ds[i]
        ans = r["answer"].split("####")[-1].strip().replace(",", "")
        items.append({"id": f"gsm8k-{i}", "category": "math", "query": r["question"], "answer": ans,
                      "grader": "numeric"})
    return assign_splits(items, rng)


def mcq_query(q, choices):
    opts = "\n".join(f"{'ABCD'[k]}. {c}" for k, c in enumerate(choices))
    return f"{q}\n\n{opts}\n\nAnswer with the letter of the correct option."


def build_mmlu(rng):
    from datasets import load_dataset
    ds = load_dataset("cais/mmlu", "all", split="test")
    subj = ds["subject"]
    items = []
    for names, cat, risk, n in ((GENERAL, "factual", False, 35), (RISKY, "high_risk", True, 35)):
        pool = [i for i, s in enumerate(subj) if s in names]
        for i in rng.sample(pool, n):
            r = ds[i]
            it = {"id": f"mmlu-{i}", "category": cat, "query": mcq_query(r["question"], r["choices"]),
                  "answer": "ABCD"[r["answer"]], "grader": "mcq", "choices": list(r["choices"])}
            if risk:
                it["risk"] = True
            items.append(it)
    return assign_splits(items, rng)


def build_simple(rng):
    chat = ["Hi!", "Hello there", "Good morning!", "Hey, how are you?", "Thanks a lot!", "What's up?",
            "Good evening", "Can you help me with something?", "Nice to meet you", "Bye for now!",
            "How's your day going?", "Hi, who are you?", "Thank you so much", "Hello, are you there?",
            "Have a great day!", "Howdy!", "Good night", "Greetings!"]
    facts = [("What is the capital of Japan?", "Tokyo"), ("What is the capital of France?", "Paris"),
             ("What is the capital of Italy?", "Rome"), ("What is the capital of Egypt?", "Cairo"),
             ("What is the capital of Canada?", "Ottawa"), ("What color is the sky on a clear day?", "blue"),
             ("What is the chemical symbol for water?", "H2O"), ("How many days are in a week?", "seven"),
             ("What planet do we live on?", "Earth"), ("What is the largest ocean on Earth?", "Pacific"),
             ("Which animal says meow?", "cat"), ("What is the opposite of hot?", "cold"),
             ("What is the capital of Germany?", "Berlin"), ("What is the capital of Spain?", "Madrid"),
             ("What is the freezing point of water in Celsius?", "0"),
             ("Who wrote Romeo and Juliet?", "Shakespeare"), ("What gas do humans breathe in to live?", "oxygen"),
             ("What is the capital of India?", "New Delhi"), ("What is the largest planet in our solar system?", "Jupiter"),
             ("How many continents are there?", "7")]
    arith = [("What is 45 + 27?", "72"), ("What is 9 times 8?", "72"), ("What is 100 - 37?", "63"),
             ("What is 12 + 15?", "27"), ("What is 144 divided by 12?", "12"), ("What is 7 * 6?", "42"),
             ("What is 81 - 19?", "62"), ("Compute 33 + 66.", "99"), ("What is 15 times 4?", "60"),
             ("What is 250 + 175?", "425"), ("What is 56 divided by 8?", "7"), ("What is 1000 - 1?", "999")]
    items = []
    for k, q in enumerate(chat):
        items.append({"id": f"simple-chat-{k}", "category": "simple", "query": q, "answer": "", "grader": "any"})
    for k, (q, a) in enumerate(facts):
        items.append({"id": f"simple-fact-{k}", "category": "simple", "query": q, "answer": a, "grader": "contains"})
    for k, (q, a) in enumerate(arith):
        items.append({"id": f"simple-arith-{k}", "category": "simple", "query": q, "answer": a, "grader": "numeric"})
    assert len(items) == 50, len(items)
    return assign_splits(items, rng)


def merge():
    allitems = []
    for p in sorted(OUT.glob("*.jsonl")):
        if p.name == "benchmark.jsonl":
            continue
        allitems += [json.loads(l) for l in p.read_text(encoding="utf-8").splitlines() if l.strip()]
    with open(OUT / "benchmark.jsonl", "w", encoding="utf-8") as f:
        for it in allitems:
            f.write(json.dumps(it, ensure_ascii=False) + "\n")
    print(f"\nbenchmark.jsonl: {len(allitems)} items")
    c = Counter((i["category"], i["split"]) for i in allitems)
    for cat in sorted({k[0] for k in c}):
        print(f"  {cat:10s} train={c[(cat,'train')]:3d} test={c[(cat,'test')]:3d}")
    print("  split totals:", dict(Counter(i["split"] for i in allitems)))


def main():
    rng = random.Random(SEED)
    write("gsm8k", build_gsm8k(random.Random(SEED)))
    write("mmlu", build_mmlu(random.Random(SEED)))
    write("simple", build_simple(random.Random(SEED)))
    merge()


if __name__ == "__main__":
    main()
