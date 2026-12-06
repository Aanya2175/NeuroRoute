# NeuroRoute: Self-Optimizing AI Inference Architecture

> **Every input gets its own compute path.** NeuroRoute estimates how hard and how risky a request is. It then designs a graph of models and tools for that request, runs it, checks its own confidence, and escalates only when needed. A contextual bandit learns from the cost and quality of every decision.

<!-- RESULTS_HEADLINE -->
> **Measured live on 63 paired held-out questions:** NeuroRoute (full action space, verification and tools) reaches **82.5% accuracy** vs **79.4%** for an always-large pipeline. It spends more per request ($0.00030 vs $0.00019) because high-risk items always get verified. In a trace-driven replay on 100 items, the same router run as a cheap-first cascade matches the large model's 76% at **9% lower cost** (τ=0.65).

**Live demo:** [neuroroute-09cb.onrender.com](https://neuroroute-09cb.onrender.com) (free tier: the first load after idle takes ~1 min) · **Demo video:** [youtu.be/M2VBcfbAtII](https://youtu.be/M2VBcfbAtII) · **Docs:** [Architecture](docs/ARCHITECTURE.md) · [AI & model details](docs/AI_DETAILS.md) · [API](docs/API_CONTRACT.md) · [Deployment](docs/DEPLOYMENT.md) · [Third-party disclosure](docs/THIRD_PARTY.md)


## Pitch deck (interactive)
> The slides, as a clickable README. Open a section to expand it. Every number comes from `eval/results/`.

**Jump to:** [01 Basic info](#01-basic-info) · [02 Problem](#02-problem--context) · [03 Solution](#03-solution-overview) · [04 AI](#04-ai) · [05 Impact & demo](#05-impact--demo) · [AI checklist](#ai-track-checklist)

### 01 Basic info
<details><summary><b>Open</b></summary>

| | |
|---|---|
| Project | **NeuroRoute: Self-Optimizing AI Inference Architecture** |
| Track | AI |
| Team / ID | _see submission form_ |
| One line | Every input gets its own compute path: small when it can be, verified when it must be. |
</details>

### 02 Problem & context
<details><summary><b>Open</b></summary>

- **Problem:** fixed `Input → Model → Output` pipelines spend the same compute on a greeting as on a legal question. They either overspend on every request (always large) or under-serve the hard and risky ones (always small, never verified).
- **Who feels it:** ML-platform teams serving LLM features at scale; copilots and support bots with mixed traffic; health, legal and finance products that need verification on risky answers.
- **Why it matters:** inference is the recurring cost of AI products. Routing each request to just enough compute, and checking only what is risky, controls both spend and error rate.
- **Mapped challenge:** the seven decisions in the brief (model, retrieval, vision/audio, tool, verification, budget, stopping) are each made per request. See [the table below](#the-solution).
</details>

### 03 Solution overview
<details><summary><b>Open</b></summary>

```mermaid
flowchart LR
  A[Input<br/>text / image / audio] --> B[Complexity Estimator<br/>difficulty · risk · retrieval · tool · modality]
  B --> C[Graph Generation<br/>rule prior ⊕ LinUCB bandit → 1 of 12 pathways]
  C --> D[Async DAG Execution<br/>LLM tiers · RAG · tools · vision · STT · verifier]
  D --> E{Confidence Check<br/>8 calibrated signals}
  E -- confident --> F[Answer + trace]
  E -- low & budget left --> G[Escalate<br/>fix weakest signal] --> C
  F -. reward = quality − cost − latency .-> C
```

**What was built:** 12 pathway templates from 11 components · async DAG executor · learned estimator · LinUCB router · calibrated confidence · cost model · FastAPI + SSE · React Flow dashboard · benchmark harness · training pipeline · 75 tests.

![Dashboard: high-risk medical question on the verified pathway](docs/img/playground_medical.png)
</details>

### 04 AI
<details><summary><b>Open</b></summary>

| Technique | Where |
|---|---|
| GenAI, multi-tier LLMs | ALLaM 2 7B (small), gpt-oss-20b (medium), gpt-oss-120b (large), Qwen 3.8 27B (verifier), all on the Groq free tier |
| RAG | bge-small-en-v1.5 (384-d, ONNX on CPU) + FAISS IndexFlatIP over 2490 Wikipedia passages |
| Agents / tools | program-aided math in a sandboxed subprocess, calculator, unit and date tools |
| Multimodal | Gemma 4 31B vision (OpenRouter), Whisper large-v3-turbo speech-to-text |
| Learning | LinUCB bandit router, logistic estimator heads, confidence calibrator, trained on 60 train items / 217 pathway runs |

![Math word problem on the tool pathway](docs/img/playground_math.png)
</details>

### 05 Impact & demo
<details open><summary><b>Open</b></summary>

| Evidence | Result |
|---|---|
| Live, 63 paired held-out questions | **+3.2 pts accuracy** vs always-large (82.5% vs 79.4%), at higher cost because every high-risk item is verified |
| Replay over recorded outcomes, 100 items | **same accuracy at −9% cost**, or −2 pts at **−31% cost** |
| Strongest category | math: 100% (tool pathway), vs 57% for small |

**Demo flow:** easy query → math (tool) → multi-hop (RAG) → medical (verified) → compare mode → benchmark tab → router brain.

![Benchmark tab](docs/img/tab_benchmark.png)
</details>

### AI-track checklist
<details><summary><b>Open</b></summary>

Models and providers, datasets, fine-tuning (none for the LLMs; the control plane is trained), training time (25 min of exploration + 7 s of fitting on CPU), token usage for four scenarios, p50/p95 latency, hardware (CPU only, no GPU), embeddings and vector DB, and pipeline details are all in **[docs/AI_DETAILS.md](docs/AI_DETAILS.md)**, generated from the result files.
</details>

---

## The problem
Production AI stacks usually hard-wire `Input → Model → Output`. A greeting then costs as much as a multi-hop legal question, while the hard question still gets only one unverified pass. Teams end up choosing between **overspending** (always run the big model) and **under-serving** (always run the cheap one). Neither choice is safe for high-stakes answers.

**Who this is for:** platform and ML-infra teams serving LLM features at scale; product teams whose traffic mixes trivial and expert queries (support bots, copilots, search); regulated domains (health, legal, finance) that need verification on risky answers without paying for it on every request.

## The solution
```
Input → Complexity Estimator → Model/Tool Graph Generation → Execution → Confidence Check → Escalation/Termination
                                        ↑                                                              │
                                        └──────────── reward = quality − cost − latency ◄──────────────┘
```

| Decision the brief requires | How NeuroRoute decides |
|---|---|
| Which model should run? | Planner scores 12 pathway templates across small / medium / large tiers: rule-based prior blended with a LinUCB contextual bandit |
| Is retrieval necessary? | Estimator's `needs_retrieval` (multi-hop cues + learned head) → `rag_*` pathways; weak grounding triggers RAG on escalation |
| Is vision/audio needed? | Modality detection → `vision.describe` / Whisper speech-to-text nodes are added to the graph |
| Should an external tool run? | `tool_hint`: calculator, unit converter, date tool, or program-aided Python math in a sandbox |
| Should another model verify? | Risk ≥ 0.6 forces verified pathways; an independent-family verifier also runs on escalation |
| How much budget to allocate? | Per-request latency/cost/token budget; the live cost model predicts each graph's critical-path latency and cost before running it |
| When to stop reasoning? | Calibrated confidence ≥ target, or budget spent, or no more capable pathway (`no_gain`) |

## Key features
- **Per-input graph design:** 12 pathway templates built from 11 components (3 LLM tiers, retriever, 4 tools, vision, speech, verifier, aggregator), run as an async DAG with parallel branches.
- **Self-optimizing router:** LinUCB contextual bandit, trained counterfactually on a held-out train split and updated online from every request.
- **Learned complexity estimator:** lexical/structural features plus bge-small embeddings feed logistic heads for *P(small model suffices)* and *P(needs retrieval)*.
- **Multi-signal confidence:** self-consistency, cross-model agreement, tool agreement, verifier verdict, retrieval grounding, hedging and a prior, combined by a calibrated logistic model. Hard gates apply to risky or rejected answers.
- **Automatic escalation** that targets the failing signal (weak grounding → RAG; disagreement → verified ensemble).
- **Full cost/latency/token accounting** per node, per attempt and per request, streamed live to the dashboard.
- **Live dashboard:** animated pathway graph, confidence breakdown, budget controls, side-by-side "fixed vs NeuroRoute" mode, benchmark explorer and a router-brain view.
- **Provider-agnostic:** Groq / Gemini / OpenRouter / Anthropic / local Ollama, with per-tier fallback chains. Runs fully local on CPU if no keys are set.

## Results
<!-- RESULTS_TABLE -->
| Pipeline | Accuracy | Avg latency | p50 / p95 latency | Avg cost / request | Avg tokens |
|---|---|---|---|---|---|
| **NeuroRoute (adaptive)** | 82.5% | 1612 ms | 1319 / 3967 ms | $0.000301 | 1174 |
| Fixed: small model | 63.5% | 560 ms | 429 / 1110 ms | $0.000029 | 499 |
| Fixed: large model | 79.4% | 1156 ms | 872 / 3208 ms | $0.000192 | 475 |
| Fixed: RAG + medium | 79.4% | 1119 ms | 802 / 2356 ms | $0.000080 | 893 |

Per-category accuracy:

| Category | NeuroRoute (adaptive) | Fixed: small model | Fixed: large model | Fixed: RAG + medium |
|---|---|---|---|---|
| factual | 83% (n=12) | 83% (n=12) | 83% (n=12) | 75% (n=12) |
| high_risk | 69% (n=13) | 54% (n=13) | 69% (n=13) | 62% (n=13) |
| math | 100% (n=14) | 57% (n=14) | 100% (n=14) | 93% (n=14) |
| retrieval | 55% (n=11) | 27% (n=11) | 36% (n=11) | 73% (n=11) |
| simple | 100% (n=13) | 92% (n=13) | 100% (n=13) | 92% (n=13) |

![Accuracy vs cost](eval/results/main/figures/accuracy_vs_cost.png)
![Replay frontier](eval/results/main/figures/replay_frontier.png)
![Accuracy by category](eval/results/main/figures/accuracy_by_category.png)

Full details, including token usage per scenario and training: [docs/AI_DETAILS.md](docs/AI_DETAILS.md)

## Quick start
```bash
git clone https://github.com/Aanya2175/NeuroRoute && cd NeuroRoute
python -m venv .venv && .venv/Scripts/activate        # Windows (use bin/activate on macOS/Linux)
pip install -r requirements.txt
cp .env.example .env                                   # add a free GROQ_API_KEY (and optionally OPENROUTER/GEMINI)

python scripts/build_corpus.py      # HotpotQA corpus → FAISS index (~2-4 min, CPU)
python scripts/build_datasets.py    # benchmark (GSM8K, MMLU, HotpotQA, simple) with train/test split
python scripts/train_router.py --limit 60              # learn router + estimator + calibrator on the train split
uvicorn api.server:app --port 8000                     # API + dashboard at http://localhost:8000

cd web && npm install && npm run dev                   # (optional) dashboard dev server on :5173
python -m eval.run_benchmark --split test --limit 100 --tag main   # reproduce the comparison
python -m eval.plots --tag main
python -m eval.replay --tag main            # cost/accuracy frontier from recorded outcomes
python -m eval.measure_scenarios --repeats 2 # token usage per scenario
python -m eval.make_ai_details               # regenerate docs/AI_DETAILS.md and README results
pytest -q
```
Run without any API key by setting `NEUROROUTE_PROVIDERS=ollama` and pulling `llama3.2:3b` and `qwen2.5:1.5b` in Ollama.

## Repository layout
```
NeuroRoute/
├── neuroroute/              # core engine (Python package)
│   ├── engine.py            # orchestrator: async DAG executor, confidence/escalation loop, online learning
│   ├── config.py            # model catalog, fallback chains, prices, engine constants
│   ├── types.py             # Pydantic contracts (request, budget, graph, results, trace)
│   ├── routing/             # estimator.py · planner.py (12 pathways, budget filter) · policy.py (LinUCB bandit)
│   ├── scoring/             # confidence.py (8 calibrated signals) · answers.py (extraction, agreement)
│   ├── runtime/             # providers.py (Groq/OpenRouter/Gemini/Anthropic/Ollama, rate limits, failover)
│   │                        # telemetry.py (cost model) · embeddings.py · sandbox.py
│   └── components/          # llm, verifier, aggregator, retriever, tools, vision, audio
├── api/                     # FastAPI REST + SSE server; serves the built dashboard
├── web/                     # React + TypeScript + React Flow dashboard
├── scripts/                 # data and training pipeline: build_corpus · build_datasets · train_router
├── eval/                    # benchmark harness, graders, summaries, plots, replay, scenario + docs generators
│   └── results/             # measured results (JSON/JSONL) and figures
├── data/                    # trained artifacts, benchmark datasets, FAISS index
├── tests/                   # unit and integration tests (pytest)
├── docs/                    # architecture, AI details, API contract, deployment, third-party disclosure
├── Dockerfile · render.yaml # container image and Render blueprint
└── requirements.txt · .env.example
```

## Technology stack
Python 3.11 · FastAPI · Pydantic · httpx (async) · FAISS · fastembed (ONNX bge-small) · scikit-learn · NumPy · React 18 · TypeScript · Vite · Tailwind · React Flow · Recharts · Docker · Render (free tier). Models: open-weight LLMs on Groq's free tier (ALLaM 2 7B, gpt-oss-20b, gpt-oss-120b, Qwen 3.8 27B, Whisper v3 turbo), Gemma 4 vision via OpenRouter, and local Ollama fallbacks. Full list with licences: [docs/THIRD_PARTY.md](docs/THIRD_PARTY.md).

## Submission links
- Source: https://github.com/Aanya2175/NeuroRoute
- Live demo: https://neuroroute-09cb.onrender.com (Render free tier; see [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md))
- Demo video: https://youtu.be/M2VBcfbAtII
