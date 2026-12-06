# NeuroRoute HTTP API contract

Backend: FastAPI at `http://localhost:8000`. All JSON. Schemas are the pydantic models in `neuroroute/types.py`.

| Method | Path | Body | Returns |
|---|---|---|---|
| GET | `/api/health` | – | `{status, version}` |
| GET | `/api/catalog` | – | `{tiers: {small\|medium\|large\|verifier\|vision\|stt: {provider, model, price_in, price_out, free, params_b} \| null}, components: {key: {description, nominal_ms}}}` |
| POST | `/api/infer` | `InferenceRequest` | `InferenceResponse` |
| POST | `/api/infer/stream` | `InferenceRequest` | `text/event-stream` of `TraceEvent` (see below) |
| GET | `/api/stats` | – | `{requests, avg_latency_ms, avg_cost_usd, avg_confidence, pathway_counts: {pathway: n}, escalation_rate, est_savings_vs_large_pct}` |
| GET | `/api/policy` | – | `{arms: [{pathway, pulls, mean_reward}], total_updates}` |
| GET | `/api/benchmark` | – | contents of `eval/results/summary.json` (404 if not run) |
| GET | `/api/examples` | – | `[{label, query, category, image_b64?}]` |

`InferenceRequest.mode`: `adaptive` (NeuroRoute) or a fixed baseline: `fixed_small`, `fixed_large`, `fixed_rag`, `fixed_ensemble`.

## SSE stream

Each SSE message: `event: <type>` and `data: <TraceEvent JSON>`. `TraceEvent = {type, request_id, data, ts}`.

| type | data |
|---|---|
| `estimate` | `{profile: ComplexityProfile}` |
| `plan` | `{attempt: int, graph: ExecutionGraph, budget_left: {latency_ms, cost_usd, tokens}}` |
| `node_start` | `{attempt, node_id, component, kind, label}` |
| `node_end` | `{attempt, result: NodeResult}` (output truncated to ~800 chars) |
| `confidence` | `{attempt, report: ConfidenceReport}` |
| `escalate` | `{from_attempt, reason, next_pathway}` |
| `final` | `{response: InferenceResponse}` |
| `error` | `{message}` |

Graph for the UI: `ExecutionGraph.nodes[i].depends_on` gives the edges; draw an implicit `input` node feeding every node without deps, and an `output` node fed by `answer_node`. Each attempt is a new graph (escalation). Show them stacked or as successive columns.

## Pathways (planner templates), cheapest to most expensive
`direct_small`, `tool_small`, `direct_medium`, `rag_medium`, `tool_medium`, `vision_medium`, `direct_large`, `rag_large`, `verified_large`, `ensemble_verified`.
