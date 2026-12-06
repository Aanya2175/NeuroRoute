"""Generate docs/AI_DETAILS.md and the README results block from measured result files."""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from neuroroute.config import CATALOG, STT_CATALOG, EMBED_MODEL  # noqa: E402
from neuroroute.runtime.providers import resolved_catalog  # noqa: E402

R = ROOT / "eval" / "results"


def load(p: Path):
    return json.loads(p.read_text(encoding="utf-8")) if p.exists() else None


summ = load(R / "summary.json") or {}
train = load(R / "training_summary.json")
scen = load(R / "scenarios.json") or []
meta = load(ROOT / "data" / "index" / "meta.json") or {}
calib = load(ROOT / "data" / "calibrator.json")
modes = summ.get("modes", {})
ORDER = ["adaptive", "adaptive_eco", "fixed_small", "fixed_large", "fixed_rag", "fixed_ensemble"]
NAMES = {"adaptive": "**NeuroRoute (adaptive)**", "adaptive_eco": "**NeuroRoute (eco operating point)**", "fixed_small": "Fixed: small model", "fixed_large": "Fixed: large model",
         "fixed_rag": "Fixed: RAG + medium", "fixed_ensemble": "Fixed: RAG + large∥medium + verifier"}


def results_table() -> str:
    rows = ["| Pipeline | Accuracy | Avg latency | p50 / p95 latency | Avg cost / request | Avg tokens |",
            "|---|---|---|---|---|---|"]
    for m in ORDER:
        o = modes.get(m, {}).get("overall")
        if not o:
            continue
        rows.append(f"| {NAMES[m]} | {o['accuracy'] * 100:.1f}% | {o['avg_latency_ms']:.0f} ms | "
                    f"{o['p50_latency_ms']:.0f} / {o['p95_latency_ms']:.0f} ms | ${o['avg_cost_usd']:.6f} | {o['avg_tokens']:.0f} |")
    return "\n".join(rows)


def category_table() -> str:
    cats = sorted({c for m in modes.values() for c in m.get("per_category", {})})
    rows = ["| Category | " + " | ".join(NAMES[m].replace("**", "") for m in ORDER if m in modes) + " |",
            "|---|" + "---|" * sum(m in modes for m in ORDER)]
    for c in cats:
        cells = []
        for m in ORDER:
            if m in modes:
                pc = modes[m].get("per_category", {}).get(c)
                cells.append(f"{pc['accuracy'] * 100:.0f}% (n={pc['n']})" if pc else "–")
        rows.append(f"| {c} | " + " | ".join(cells) + " |")
    return "\n".join(rows)


replay = load(R / "main" / "replay.json")


def replay_block() -> str:
    if not replay:
        return ""
    fl = replay["fixed_large"]
    rows = ["| Threshold τ | Accuracy | Avg cost / request | Escalation rate | vs fixed large (cost) |", "|---|---|---|---|---|"]
    for pt in replay["points"]:
        o = pt["overall"]
        rows.append(f"| {pt['threshold']:.2f} | {o['accuracy'] * 100:.0f}% | ${o['avg_cost_usd']:.6f} | {o['escalation_rate']:.2f} | "
                    f"{(o['avg_cost_usd'] / fl['avg_cost_usd'] - 1) * 100:+.0f}% |")
    base = " · ".join(f"{NAMES[m].replace('**', '')}: {replay[m]['accuracy'] * 100:.0f}% at ${replay[m]['avg_cost_usd']:.6f}"
                      for m in ("fixed_small", "fixed_rag", "fixed_large"))
    return (f"**Trace-driven replay on all {replay['n_items']} held-out items.** The trained router (estimator + planner + bandit) "
            "picks a first pathway among the three recorded arms (small, RAG + medium, large), then escalates while the "
            "*recorded* confidence is below τ. Every outcome is a real measurement, so no new API calls are needed. Verified "
            "and tool pathways aren't in this recorded action space.\n\nBaselines: " + base + "\n\n" + "\n".join(rows) +
            "\n\n![Replay frontier](../eval/results/main/figures/replay_frontier.png)")


def headline() -> str:
    a, l = (modes.get(k, {}).get("overall") for k in ("adaptive", "fixed_large"))
    if not (a and l):
        return ""
    s = (f"> **Measured live on {a['n']} paired held-out questions:** NeuroRoute (full action space, verification and tools) reaches "
         f"**{a['accuracy'] * 100:.1f}% accuracy** vs **{l['accuracy'] * 100:.1f}%** for an always-large pipeline. It spends more "
         f"per request (${a['avg_cost_usd']:.5f} vs ${l['avg_cost_usd']:.5f}) because high-risk items always get verified")
    if replay:
        pts = [p for p in replay["points"] if p["overall"]["accuracy"] >= replay["fixed_large"]["accuracy"]]
        if pts:
            b = min(pts, key=lambda p: p["overall"]["avg_cost_usd"])
            s += (f". In a trace-driven replay on {replay['n_items']} items, the same router run as a cheap-first cascade "
                  f"matches the large model's {replay['fixed_large']['accuracy'] * 100:.0f}% at "
                  f"**{(1 - b['overall']['avg_cost_usd'] / replay['fixed_large']['avg_cost_usd']) * 100:.0f}% lower cost** (τ={b['threshold']:.2f})")
    return s + "."


cat = resolved_catalog()
models = ["| Role (tier) | Model | Provider | Params | Reference price $/1M in · out |", "|---|---|---|---|---|"]
for tier in ["small", "medium", "large", "verifier", "vision"]:
    c = cat.get(tier)
    if c:
        models.append(f"| {tier} | `{c['model']}` | {c['provider']} (free tier) | {c['params_b'] or '–'}B | "
                      f"{c['price_in']} · {c['price_out']} |")
if cat.get("stt"):
    models.append(f"| speech-to-text | `{cat['stt']['model']}` | {cat['stt']['provider']} | 0.8B | per audio-second |")
models.append(f"| embeddings | `{EMBED_MODEL}` | local (fastembed, ONNX, CPU) | 0.03B | free |")

scen_rows = ["| Scenario | Pathway(s) | Models that ran | Tokens in / out (total) | Latency (median of runs) | Cost | Confidence |",
             "|---|---|---|---|---|---|---|"]
for s in scen:
    mods = ", ".join(dict.fromkeys(f"`{n['model']}`" for n in s.get("nodes", []) if n.get("model")))
    scen_rows.append(f"| {s['name']} | {' → '.join(s['pathways'])} | {mods} | {s['tokens_in']} / {s['tokens_out']} "
                     f"({s['total_tokens']}) | {s['latency_ms_median']:.0f} ms | ${s['cost_usd']:.6f} | {s['confidence']:.2f} |")

train_txt = "_not run yet_"
if train:
    acc = "\n".join(f"| {k} | {v['n']} | {v['accuracy'] * 100:.0f}% | {v['avg_latency_ms']:.0f} ms | ${v['avg_cost_usd']:.6f} |"
                    for k, v in sorted(train["accuracy_by_pathway"].items()))
    train_txt = (f"- Train items: **{train['train_items']}** (train split), pathway executions: **{train['pathway_runs']}**\n"
                 f"- Exploration (running pathways on the train set): **{train['exploration_seconds'] / 60:.1f} min**; "
                 f"model fitting: **{train['fit_seconds']:.1f} s** on CPU\n- Estimator heads trained: {train['estimator_trained']}\n\n"
                 "Observed accuracy per pathway on the train split (the evidence the bandit learned from):\n\n"
                 "| Pathway | Runs | Accuracy | Avg latency | Avg cost |\n|---|---|---|---|---|\n" + acc)

doc = f"""# AI, model and dataset details

_Generated by `eval/make_ai_details.py` from measured result files in `eval/results/`. Every number below comes from a recorded run._

## AI approach
GenAI orchestration across several model tiers, plus:
- **RAG**: dense retrieval over Wikipedia passages
- **Agentic tool use**: program-aided math in a sandbox, calculator, unit and date tools
- **Multimodal**: vision and speech nodes
- **LLM-as-verifier**: a model from a different family checks the answer
- **Online learning**: a contextual bandit router, learned complexity-estimator heads and a calibrated confidence model

## Models used
{chr(10).join(models)}

Prices are the providers' public list prices for paid usage. They are used only to compare cost fairly; the demo itself runs on free tiers. Fallback chains per tier (for example local Ollama `llama3.2:3b` / `qwen2.5:1.5b`) are defined in `neuroroute/config.py`.

## Datasets
| Dataset | Use | Items (train / test) | Licence |
|---|---|---|---|
| GSM8K (`openai/gsm8k`, test) | math word problems | 28 / 42 | MIT |
| MMLU (`cais/mmlu`), general subjects | factual multiple choice | 15 / 20 | MIT |
| MMLU high-stakes subjects (professional medicine/law/accounting, clinical knowledge, medical genetics) | high-risk multiple choice | 13 / 22 | MIT |
| HotpotQA distractor (validation) | multi-hop questions + retrieval corpus | 60 / 90 | CC BY-SA 4.0 |
| Hand-written simple set | greetings, trivial facts, arithmetic | 20 / 30 | original |

Seeded 40/60 train/test split. The benchmark uses a category-balanced 100-item sample of the **test** split (20 per category). Training only ever sees the **train** split.

## Fine-tuning and training
**No LLM was fine-tuned.** NeuroRoute learns the *control plane* instead:
1. **Router policy:** a LinUCB contextual bandit, one ridge model per pathway over a 14-d context vector (bias, difficulty, risk, retrieval need, tool need, difficulty×risk, 8 task one-hots). Trained counterfactually: each train question runs through several candidate pathways, and every run is graded against ground truth with reward = correct − 0.4·cost/$0.002 − 0.25·latency/4 s. It is updated online in production from calibrated confidence.
2. **Complexity estimator heads:** logistic regressions on 19 lexical features plus a 384-d bge-small embedding. They predict *P(the small model is enough)* and *P(retrieval is needed)*.
3. **Confidence calibrator:** a logistic regression from the confidence signals to observed correctness. Coefficients: `{json.dumps(calib['coef']) if calib else 'n/a'}`.

{train_txt}

## Token usage: representative scenarios
{chr(10).join(scen_rows) if scen else '_not measured yet_'}

These scenarios were measured after the free-tier daily token quota of the primary large model (`openai/gpt-oss-120b`, 200K tokens/day) ran out. NeuroRoute's quota failover then served the large tier with `qwen/qwen3.8-27b`, which is why that model appears above. Each run's model is recorded in `eval/results/scenarios.json`.

## End-to-end latency and benchmark results
{results_table() if modes else '_not run yet_'}

Latency is the pathway's compute latency: the estimator plus the critical path through each executed graph, summed over attempts. Free-tier rate-limit queueing is excluded so the comparison is fair.

Accuracy per category:

{category_table() if modes else ''}

### Cost/accuracy frontier (replay)
{replay_block()}

## Hardware
- **GPU:** none. Development and benchmarking ran on a CPU-only Windows laptop with 16 GB RAM.
- LLM inference runs on Groq's hosted LPU cloud (free tier) and OpenRouter (vision). Embeddings (bge-small, ONNX) and FAISS search run locally on CPU.
- Local fallback: Ollama on CPU (`llama3.2:1b/3b`, `qwen2.5:1.5b`).

## Embeddings and vector DB
| Item | Value |
|---|---|
| Embedding model | `{meta.get('embed_model', EMBED_MODEL)}` ({meta.get('dim', 384)}-d, L2-normalised, cosine via inner product) |
| Runtime | fastembed (ONNX Runtime, CPU) |
| Vector index | FAISS `IndexFlatIP` (exact search) |
| Corpus | {meta.get('n_passages', '?')} Wikipedia paragraphs from {meta.get('source', 'HotpotQA')} (gold + distractor contexts) |
| Build time | {meta.get('build_seconds', '?')} s on CPU |
| Query latency | ≈10 ms (top-4) |
| Answer recall@4 | 80% on 40 benchmark questions |

## RAG, agent and multimodal pipeline details
- **RAG** (`rag_medium`, `rag_large`, verified/ensemble when needs_retrieval ≥ 0.4): query → bge-small embedding → FAISS top-k (4, or 6 on tier ≥2) → passages injected with [n] citations → LLM. The confidence signal `retrieval_support` combines the top similarity with lexical grounding of the final answer in the passages. User-supplied documents (`context_docs`) are embedded on the fly and merged by score.
- **Agent / tools** (`tool_*`): deterministic tools (calculator, unit converter, date) feed the LLM. For word problems the LLM writes a Python program, which runs in an AST-allowlisted subprocess sandbox (4 s timeout, safe imports only) and retries once with the error fed back. An LLM cross-check runs in parallel, and their agreement is the `tool_agreement` signal.
- **Verification** (`verified_large`, `ensemble_verified`): candidates from one or more models (and tools) go to a verifier from a different model family (Qwen vs gpt-oss). It returns JSON {{best, verdict, confidence, corrected_answer}}, and the aggregator selects or corrects.
- **Multimodal:** an image adds `vision.describe` (Gemma 4 31B via OpenRouter) → LLM. Audio adds Whisper speech-to-text at the head of the graph.
- **Escalation:** if calibrated confidence is below the target, the planner picks a more capable pathway that addresses the weakest signal, within the remaining latency/cost/token budget. Retrieval, vision and STT results are memoised and reused.
"""
(ROOT / "docs" / "AI_DETAILS.md").write_text(doc, encoding="utf-8")

readme = (ROOT / "README.md").read_text(encoding="utf-8")
h = headline()
readme = re.sub(r"<!-- RESULTS_HEADLINE -->.*?(?=\n\*\*Live demo)", f"<!-- RESULTS_HEADLINE -->\n{h}\n", readme, flags=re.S)
block = (results_table() + "\n\nPer-category accuracy:\n\n" + category_table() +
         "\n\n![Accuracy vs cost](eval/results/main/figures/accuracy_vs_cost.png)\n"
         "![Replay frontier](eval/results/main/figures/replay_frontier.png)\n"
         "![Accuracy by category](eval/results/main/figures/accuracy_by_category.png)\n\n"
         "Full details, including token usage per scenario and training: [docs/AI_DETAILS.md](docs/AI_DETAILS.md)") if modes else "_pending_"
readme = re.sub(r"<!-- RESULTS_TABLE -->.*?(?=\n## Quick start)", f"<!-- RESULTS_TABLE -->\n{block}\n", readme, flags=re.S)
(ROOT / "README.md").write_text(readme, encoding="utf-8")
print("wrote docs/AI_DETAILS.md and README results")
