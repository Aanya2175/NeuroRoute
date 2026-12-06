# NeuroRoute: Project Reference

> The single source of truth for this build. Check every design decision, deliverable and slide against this file.
> Update §9 (Decisions log) and §10 (Open questions) as the project moves forward.

---

## 0. How we work (from AGENTS.md)

- **Opus 5.5** (`claude-opus-5-5`) plans, orchestrates, reviews and integrates.
- **Sonnet 5.5** (`claude-sonnet-5-5`) runs the delegated subtasks (subagents spawned with `model: "sonnet"`), each with a narrow, self-contained brief.
- Opus reviews all subagent output before it is merged.

---

## 1. Problem statement (verbatim)

**NeuroRoute: Self-Optimizing AI Inference Architecture**

Modern AI systems often use a fixed model architecture:

```
Input → Model → Output
```

Different inputs need very different amounts of computation. A simple query may use a large model it doesn't need. A hard query may need several models, tools, retrieval systems or multimodal reasoning.

### Challenge
Build an adaptive AI inference system that designs its own computational pathway for every input. Beyond choosing a model, the system must decide:

| # | Decision the system must make |
|---|---|
| D1 | Which model should run? |
| D2 | Is retrieval necessary? |
| D3 | Is vision or audio processing required? |
| D4 | Should an external tool be invoked? |
| D5 | Should another model verify the result? |
| D6 | How much computational budget should be allocated? |
| D7 | When should the system stop reasoning? |

### Required architecture
```
Input → Complexity Estimator → Model/Tool Graph Generation → Execution → Confidence Check → Escalation/Termination
```

### Reference example
| Request type | Pathway | Latency |
|---|---|---|
| Easy | Small model | ~120 ms |
| Moderate | RAG + medium model | ~600 ms |
| High-risk | Multiple models + verification | ~2.5 s |

### Expected output (must be demonstrated)
- [x] E1: At least 3 computational components or models (11 components, 4 LLMs + verifier + embeddings)
- [x] E2: Dynamic routing (12 pathway templates, prior + LinUCB)
- [x] E3: Confidence estimation (8 signals + calibrator)
- [x] E4: Cost and latency tracking (per node/attempt/request, live cost model)
- [x] E5: Automatic escalation (weakest-signal-aware re-planning)
- [x] E6: Measurable improvement over a fixed pipeline (paired live benchmark vs 3 fixed pipelines + trace-driven replay frontier)

---

## 2. What the submission must show clearly

- [ ] The problem being addressed
- [ ] Target users or stakeholders
- [ ] Proposed solution
- [ ] Key features
- [ ] Technical implementation
- [ ] Technologies and frameworks used
- [ ] A working demonstration, where applicable
- [ ] Potential impact, use case or practical value

> **Rule:** the project needs meaningful development effort. An idea without a working implementation may get limited consideration. **A working, measurable system comes first.**

---

## 3. Allowed resources and disclosure rules

Teams may use publicly available APIs, SDKs, open-source libraries, frameworks, cloud services, AI/ML models, generative AI tools and developer tools.

> **Rule:** disclose all significant third-party technologies, APIs, models, datasets and services.
> Keep the running list in `docs/THIRD_PARTY.md` (name, version, licence, purpose, link) and add to it every time a dependency is added.

---

## 4. Required outcomes (deliverables checklist)

| # | Deliverable | Artifact or location | Status |
|---|---|---|---|
| O1 | Project title | "NeuroRoute: Self-Optimizing AI Inference Architecture" | ✅ |
| O2 | Problem statement | README + deck §02 | ✅ |
| O3 | Solution overview | README + deck §03 | ✅ |
| O4 | Key features | README + deck | ✅ |
| O5 | Technology stack | README + `docs/THIRD_PARTY.md` + deck | ✅ |
| O6 | Technical architecture or workflow | `docs/ARCHITECTURE.md` + diagram + deck §03 | ✅ |
| O7 | GitHub/source repository | https://github.com/Aanya2175/NeuroRoute | ✅ |
| O8 | Live demo | Render free (render.yaml), see `deploy/DEPLOY.md`; user connects the repo | ⏳ |
| O9 | Demo video | `demo/video/neuroroute_demo.mp4` + `demo/DEMO_SCRIPT.md` | ✅ |
| O10 | Project documentation | `README.md`, `docs/` | ✅ |
| O11 | AI, model and dataset details | `docs/AI_DETAILS.md` + deck §04 and AI checklist | ✅ |

---

## 5. Judging criteria and how we target each

| Criterion | Weight | How we score here |
|---|---|---|
| Technical Implementation | **25%** | Real DAG planner and async executor, ≥6 components, confidence signals, a learned/bandit router, tests, reproducible benchmark |
| Innovation & Originality | **20%** | The system *designs a graph* per input instead of picking one model; a self-optimizing policy that learns from cost and quality feedback; budget-aware early stopping |
| Problem Solving & Impact | **20%** | Benchmark results: accuracy vs cost vs latency against fixed pipelines (Pareto chart); concrete use cases |
| User Experience | **15%** | A live dashboard that animates each request's pathway, with confidence gauge, cost meter, budget slider, and side-by-side "fixed vs NeuroRoute" mode |
| Scalability & Feasibility | **10%** | Pluggable component registry, stateless API, Docker, provider-agnostic adapters, caching |
| Presentation & Demonstration | **10%** | Tight deck in the mandated order, 3–4 min demo video, live URL |

---

## 6. Deck (PPT) format: mandatory order

Build the deck in this order. After the five sections, add the AI-track checklist (§7) **at the end**.

### 01: Basic Information
- Full name
- Track name
- Project ID
- Project title

### 02: Problem & Context
- Problem statement
- Target users and stakeholders
- Why this problem matters (business or operational relevance)
- Mapped challenge

### 03: Solution Overview
- Solution architecture or workflow diagram
- Key technologies and frameworks used
- What was built

### 04: AI
- AI approach: GenAI / RAG / Agents / Computer Vision / NLP / Speech / Multimodal, etc.
- AI-powered components

### 05: Impact & Demo Summary
- Expected impact or value (efficiency, productivity, scale, experience)
- Key differentiators and innovation
- Overview of the demo flow

---

## 7. AI-track checklist (final slides of the deck)

| # | Item | Source of truth |
|---|---|---|
| A1 | Models used | `docs/AI_DETAILS.md` |
| A2 | Model and provider | `docs/AI_DETAILS.md` |
| A3 | Datasets, if applicable | benchmark + RAG corpus sources |
| A4 | Fine-tuning details, if applicable | router or estimator training details |
| A5 | Training time | measured, recorded in `eval/results/` |
| A6 | Token usage for 2–3 representative scenarios | measured traces (easy / moderate / high-risk) |
| A7 | End-to-end latency | measured p50 and p95 per tier + overall |
| A8 | GPU used + VRAM/memory | see §8 environment facts |
| A9 | Embedding and vector DB details, if applicable | embedding model, dimension, index type, corpus size |
| A10 | RAG / Agent / Multimodal pipeline details | `docs/ARCHITECTURE.md` |

> **Rule:** every number on these slides must come from a measured run saved in `eval/results/`. No estimated figures.

---

## 8. Environment facts (checked 2026-12-06)

| Item | Value |
|---|---|
| OS | Windows 11 |
| GPU | **No NVIDIA GPU detected** (`nvidia-smi` not found), so local inference runs on CPU |
| RAM | ~16 GB |
| Python | 3.11.9 |
| Node | 22.13.1 |
| Local models (Ollama) | `llama3.2:1b` |
| Project folder | `c:\Users\aanya\Downloads\neuroroute\` |

---

## 9. Decisions log

| Date | Decision | Reason |
|---|---|---|
| 2026-12-06 | Project lives in `Downloads\neuroroute\` | Kept separate from other repos |
| 2026-12-06 | Deadline: 6 hours; "decent level, not basic" | User |
| 2026-12-06 | Free/open models first (Groq free tier, Gemini free tier, local Ollama). Anthropic/Gemini paid only for reference estimates | User |
| 2026-12-06 | Repo `neuroroute` under GitHub user `Aanya_2175`; no `gh` CLI, so the user creates the repo and we push | User + env |
| 2026-12-06 | Free-tier hosting: one Docker image (FastAPI + built React) on Hugging Face Spaces | User OK'd free tier |
| 2026-12-06 | Deck §01 personal info left as placeholders | User: "skip" |
| 2026-12-06 | Provider-agnostic model catalog with fallback chains per tier (small/medium/large/verifier/vision/stt) | Runs with or without keys |
| 2026-12-06 | Router = rule prior + LinUCB contextual bandit, trained counterfactually on the train split, online updates from confidence | Innovation + "self-optimizing" |
| 2026-12-06 | Benchmark: GSM8K, MMLU (general + high-risk subjects), HotpotQA (RAG), hand-written simple set; 40/60 train/test split | Objective grading |
| 2026-12-06 | Embeddings: BAAI/bge-small-en-v1.5 via fastembed (ONNX, CPU); vector DB: FAISS IndexFlatIP | No GPU available |

## 10. Open questions (answers needed from the user)

- [x] Full name, track name, project ID: skipped (placeholders)
- [~] API keys: user is trying to get Groq/Gemini
- [x] Deadline: 6 h
- [x] Hosting: free tier
- [x] GitHub: Aanya_2175 / neuroroute

| 2026-12-06 | Groq lineup changed: small=allam-2-7b, medium=gpt-oss-20b, large=gpt-oss-120b, verifier=qwen3.8-27b; vision=Gemma-4 via OpenRouter | Available models |
| 2026-12-06 | Reported latency = compute latency (critical path, rate-limit queueing excluded); budget enforced on compute latency | Fair comparison on throttled free tier |
| 2026-12-06 | Two adaptive operating points benchmarked: default (target conf 0.75, ≤2 escalations) and eco (0.6, ≤1) | Show the quality/cost knob |
| 2026-12-06 | gpt-oss-120b hit its free daily token quota (200K TPD) mid-benchmark: evaluation is paired on the 63 items where adaptive finished; `fixed_ensemble` and `adaptive_eco` runs blocked | Free-tier limit |
| 2026-12-06 | Daily-quota failover: a 429 "per day" marks the model exhausted and re-resolves the tier (large → qwen3.8-27b → nemotron:free) | Keep the live demo working |
| 2026-12-06 | Added a trace-driven replay (`eval/replay.py`): threshold sweep over recorded small/RAG/large outcomes on all 100 test items gives the cost/accuracy frontier | Honest cost evidence without new API calls |
| 2026-12-06 | Results framing: live, +3.2 pts accuracy vs fixed large at higher cost; replay, equal accuracy at −9% cost or −2 pts at −31% cost | Report what was measured |
| 2026-12-06 | Deck (.pptx) and demo video stay out of git; the deck goes to Google Drive, and the README carries an interactive deck section | User |
| 2026-12-06 | Live demo host: Render free web service via render.yaml (about 220 MB RAM fits 512 MB). HF Docker on CPU basic is the alternative | User: no paid hosting |
| 2026-12-06 | Deck restyled to neo-brutalist with clickable agenda and nav tabs (Google-Slides-safe hyperlinks) | User |
