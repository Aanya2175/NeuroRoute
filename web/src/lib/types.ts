// Mirrors neuroroute/types.py
export type Mode = 'adaptive' | 'fixed_small' | 'fixed_large' | 'fixed_rag' | 'fixed_ensemble'
export type NodeKind = 'llm' | 'retriever' | 'tool' | 'vision' | 'audio' | 'verifier' | 'aggregator'

export interface Budget {
  max_latency_ms: number
  max_cost_usd: number
  max_tokens: number
  max_escalations: number
  target_confidence: number
}

export interface InferenceRequest {
  query: string
  image_b64?: string | null
  audio_b64?: string | null
  context_docs?: string[]
  budget: Budget
  mode: Mode
  request_id?: string
}

export interface ComplexityProfile {
  difficulty: number
  risk: number
  needs_retrieval: number
  needs_tool: number
  task_type: string
  tool_hint?: string | null
  risk_domain?: string | null
  modalities: string[]
  signals: Record<string, number>
  estimator_ms: number
}

export interface NodeSpec {
  id: string
  kind: NodeKind
  component: string
  depends_on: string[]
  params: Record<string, unknown>
  label: string
}

export interface ExecutionGraph {
  pathway: string
  tier: number
  nodes: NodeSpec[]
  answer_node: string
  rationale: string
  est_latency_ms: number
  est_cost_usd: number
}

export interface NodeResult {
  node_id: string
  component: string
  kind: NodeKind
  output?: unknown
  ok: boolean
  error?: string | null
  latency_ms: number
  tokens_in: number
  tokens_out: number
  cost_usd: number
  model?: string | null
  provider?: string | null
  meta?: Record<string, unknown>
}

export interface ConfidenceReport {
  score: number
  signals: Record<string, number>
  passed: boolean
  reason: string
}

export interface AttemptRecord {
  attempt: number
  graph: ExecutionGraph
  results: NodeResult[]
  answer: string
  confidence: ConfidenceReport
  latency_ms: number
  cost_usd: number
  tokens: number
}

export interface InferenceResponse {
  request_id: string
  answer: string
  profile?: ComplexityProfile | null
  attempts: AttemptRecord[]
  final_confidence: number
  stop_reason: string
  total_latency_ms: number
  total_cost_usd: number
  total_tokens: number
  mode: string
}

export type TraceType = 'estimate' | 'plan' | 'node_start' | 'node_end' | 'confidence' | 'escalate' | 'final' | 'error'
export interface TraceEvent {
  type: TraceType
  request_id: string
  data: any
  ts: number
}

export interface TierInfo {
  provider: string
  model: string
  price_in: number
  price_out: number
  free: boolean
  params_b?: number | null
}
export interface Catalog {
  tiers: Record<string, TierInfo | null>
  components: Record<string, { description: string; nominal_ms: number }>
}
export interface Stats {
  requests: number
  avg_latency_ms: number
  avg_cost_usd: number
  avg_confidence: number
  pathway_counts: Record<string, number>
  escalation_rate: number
  est_savings_vs_large_pct: number
}
export interface Policy {
  arms: { pathway: string; pulls: number; mean_reward: number }[]
  total_updates: number
}
export interface Example { label: string; query: string; category: string; image_b64?: string | null }

export interface BenchStats {
  n?: number
  accuracy?: number
  avg_latency_ms?: number
  p50_latency_ms?: number
  p95_latency_ms?: number
  avg_cost_usd?: number
  total_cost_usd?: number
  avg_tokens?: number
  escalation_rate?: number
}
export interface BenchMode {
  overall?: BenchStats
  per_category?: Record<string, BenchStats>
  pathway_counts?: Record<string, number>
}
export interface BenchSummary {
  modes?: Record<string, BenchMode>
  comparison?: Record<string, any>
}

// ---- UI run state ----
export type NodeStatus = 'pending' | 'running' | 'done' | 'failed'
export interface NodeState {
  spec: NodeSpec
  status: NodeStatus
  result?: NodeResult
}
export interface AttemptState {
  attempt: number
  graph: ExecutionGraph
  nodes: Record<string, NodeState>
  confidence?: ConfidenceReport
  escalatedReason?: string
  nextPathway?: string
}
export interface LogEntry { t: number; type: TraceType; text: string }
export interface RunState {
  status: 'idle' | 'running' | 'done' | 'error'
  startedAt: number
  profile?: ComplexityProfile
  attempts: AttemptState[]
  response?: InferenceResponse
  error?: string
  log: LogEntry[]
  elapsedMs: number
  pendingReason?: string
}
