# NeuroRoute architecture

NeuroRoute is an inference *control plane*. For every input it designs a computational pathway (a DAG of models and tools), runs it, measures its own confidence, and either stops or escalates. A contextual bandit learns from the cost and quality of past decisions, so the routing improves over time.

```mermaid
flowchart LR
    IN([Input<br/>text · image · audio]) --> CE[1 · Complexity Estimator<br/>lexical features + bge-small embedding<br/>→ difficulty · risk · needs_retrieval · needs_tool · modality]
    CE --> GG[2 · Graph Generation<br/>eligible pathways → prior utility ⊕ LinUCB value<br/>→ budget filter → DAG]
    GG --> EX[3 · Execution<br/>async DAG executor · parallel branches<br/>per-node latency / tokens / cost · memoisation]
    EX --> CC[4 · Confidence Check<br/>self-consistency · cross-model · tool agreement<br/>verifier · retrieval grounding · hedging · prior]
    CC -->|score ≥ target| OUT([Answer + trace])
    CC -->|score < target & budget left| ESC[5 · Escalation<br/>more capable pathway that fixes the weakest signal]
    ESC --> GG
    OUT --> FB[6 · Feedback<br/>reward = quality − cost − latency<br/>→ bandit + cost model update]
    FB -.-> GG
```

## 1. Complexity Estimator (`neuroroute/routing/estimator.py`)

| Layer | What | Cost |
|---|---|---|
| Heuristic | 20+ features: greeting, MCQ structure, arithmetic expressions, unit/date patterns, math-word density, named-entity count, multi-hop phrasing, code cues, reasoning verbs, risk lexicons (medical/legal/financial/safety), modality flags | < 1 ms |
| Learned | `bge-small-en-v1.5` embedding (384-d, ONNX on CPU) + features → logistic-regression heads: **P(small model is enough)** → difficulty, and **P(needs retrieval)** | ~5–15 ms |

Output: `ComplexityProfile{difficulty, risk, needs_retrieval, needs_tool, task_type, tool_hint, risk_domain, modalities, signals}`. Every signal is kept in the profile, so routing decisions can be explained.

## 2. Model/Tool Graph Generation (`neuroroute/routing/planner.py`, `neuroroute/routing/policy.py`)

**Components** (registry in `neuroroute/components/`, referenced by key):

| Key | Kind | Role |
|---|---|---|
| `llm.small` / `llm.medium` / `llm.large` | llm | answerers at three capability/cost tiers |
| `retriever.dense` | retriever | FAISS dense retrieval over the knowledge corpus |
| `tool.python_math` | tool | program-aided reasoning: an LLM writes Python, which runs in a sandbox |
| `tool.calculator`, `tool.unit_convert`, `tool.datetime` | tool | deterministic tools, no LLM |
| `vision.describe` | vision | multimodal model extracts what the question needs from an image |
| `audio.transcribe` | audio | Whisper speech-to-text |
| `verifier.judge` | verifier | independent model (different family) grades the candidates |
| `aggregator.select` | aggregator | picks or corrects the final answer from candidates + verdict |

**Pathway templates** (tier = compute level):

| Tier | Pathway | DAG |
|---|---|---|
| 0 | `direct_small` | small LLM ×2 samples (self-consistency) |
| 0 | `tool_small` | deterministic tool → small LLM |
| 1 | `direct_medium` · `rag_medium` · `vision_medium` | (retriever / vision →) medium LLM |
| 1 | `tool_medium` | python_math ∥ medium LLM → aggregator |
| 2 | `direct_large` · `rag_large` · `tool_large` | the same with the large model |
| 3 | `verified_large` · `vision_verified` | (context →) large LLM [∥ tool] → verifier → aggregator |
| 4 | `ensemble_verified` | (context →) large ∥ medium [∥ tool] → verifier → aggregator |

An audio input adds a `speech→text` node at the head of any pathway.

**Selection:**
1. *Hard constraints.* Modality match; tools only when the estimator found a tool use; RAG only if an index exists; models must be configured. **Risk ≥ 0.6 → only verified pathways.**
2. *Prior utility* per pathway: `p_success = σ(7·(capacity + retrieval/tool bonuses − difficulty) + 1)`, minus a risk penalty for unverified paths, then `reward(p_success, predicted_cost, predicted_latency)`.
3. *Learned value* from **LinUCB** (one ridge-regression model per pathway over the profile vector). Blend weight `λ = min(0.7, pulls/30)` shifts from prior to learned as evidence accumulates. The UCB bonus is used only when exploration is enabled.
4. *Budget.* Predicted latency (critical path through the DAG) and cost come from the **live cost model** (an EMA of every node execution). Pathways that exceed the remaining budget are dropped.

## 3. Execution (`neuroroute/engine.py`)
- Async DAG executor: nodes start as soon as their dependencies finish, so independent branches (e.g. large ∥ medium ∥ tool) run in parallel.
- Each node reports latency, tokens in/out, USD cost, model and provider. Failures are contained per node.
- Retrieval, vision and STT results are memoised within a request, so an escalation reuses them for free.
- Events (`estimate`, `plan`, `node_start/end`, `confidence`, `escalate`, `final`) stream to the UI over SSE.

## 4. Confidence Check (`neuroroute/scoring/confidence.py`)
Signals, each in [0, 1], and only the ones the pathway produced: self-consistency, cross-model agreement, tool agreement, verifier verdict, retrieval support (top similarity + lexical grounding of the answer in the passages), hedging language, answer format, and a tier/difficulty prior. They are combined by weighted mean, blended with a **logistic calibrator fitted on the train split**.
Hard gates: high-risk without verification can't pass; a confident verifier rejection caps the score.

## 5. Escalation / termination
Stop when: confidence ≥ target · max escalations reached · latency or cost/token budget spent · no more capable eligible pathway (`no_gain`).
Otherwise re-plan with `min_tier = current tier`, excluding pathways already tried, and boost pathways that address the weakest signal (weak grounding → RAG, disagreement or verifier doubt → verified/ensemble, tool mismatch → larger model). The final answer is the most confident attempt.

## 6. Self-optimisation
- **Offline** (`scripts/train_router.py`): on the train split, several pathways run per item (counterfactual exploration) and are graded against ground truth. This fits the bandit, the estimator heads and the confidence calibrator.
- **Online**: every adaptive request updates the bandit with `reward = quality − 0.25·cost/cost_norm − 0.15·latency/latency_norm`. Quality is the first attempt's confidence, capped at 0.5 if an escalation was needed, which penalises under-provisioning. The cost model updates after every node.

## Evaluation (`eval/`)
NeuroRoute (`adaptive`) is compared on a held-out test split against fixed pipelines: `fixed_small`, `fixed_large` and `fixed_rag` (RAG + medium). A fourth, `fixed_ensemble` (RAG + large ∥ medium + verifier), is implemented, but its benchmark run was blocked by the free-tier daily token quota. A trace-driven replay (`eval/replay.py`) sweeps the confidence threshold over recorded outcomes to trace the cost/accuracy frontier. We report accuracy, average/p50/p95 latency, cost and tokens, per category and overall.
