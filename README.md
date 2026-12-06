# NeuroRoute: Self-Optimizing AI Inference Architecture

> **Every input gets its own compute path.** NeuroRoute estimates how hard and how risky a request is. It then designs a graph of models and tools for that request, runs it, checks its own confidence, and escalates only when needed. A contextual bandit learns from the cost and quality of every decision.

<!-- RESULTS_HEADLINE -->

**Live demo:** _see Submission links below_ · **Docs:** [Architecture](docs/ARCHITECTURE.md) · [AI & model details](docs/AI_DETAILS.md) · [API](docs/API_CONTRACT.md) · [Third-party disclosure](docs/THIRD_PARTY.md)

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
```
Run without any API key by setting `NEUROROUTE_PROVIDERS=ollama` and pulling `llama3.2:3b` and `qwen2.5:1.5b` in Ollama.

## Repository layout
| Path | What |
|---|---|
| `neuroroute/estimator.py` | Complexity Estimator (heuristic + learned heads) |
| `neuroroute/planner.py` | pathway templates, eligibility, scoring, budget filter, escalation choice |
| `neuroroute/policy.py` | LinUCB contextual bandit (self-optimisation) |
| `neuroroute/engine.py` | async DAG executor + confidence/escalation loop + online learning |
| `neuroroute/confidence.py` | multi-signal, calibrated confidence |
| `neuroroute/components/` | LLM tiers, verifier, aggregator, retriever, tools, vision, audio |
| `neuroroute/providers.py` · `config.py` | provider adapters, model catalog, prices |
| `api/server.py` | FastAPI REST + SSE; serves the built dashboard |
| `web/` | React + React Flow dashboard |
| `eval/` · `scripts/` | benchmark harness, graders, plots · dataset/corpus builders, training |
| `docs/` | architecture, AI details, API, third-party disclosure |

## Technology stack
Python 3.11 · FastAPI · Pydantic · httpx (async) · FAISS · fastembed (ONNX bge-small) · scikit-learn · NumPy · React 18 · TypeScript · Vite · Tailwind · React Flow · Recharts · Docker · Hugging Face Spaces. Models: open-weight LLMs on Groq's free tier (ALLaM 2 7B, gpt-oss-20b, gpt-oss-120b, Qwen 3.8 27B, Whisper v3 turbo), Gemma 4 vision via OpenRouter, and local Ollama fallbacks. Full list with licences: [docs/THIRD_PARTY.md](docs/THIRD_PARTY.md).

## Submission links
- Source: https://github.com/Aanya2175/NeuroRoute
- Live demo: _to be added_
- Demo video: _to be added_
