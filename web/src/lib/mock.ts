import type { ComplexityProfile, ExecutionGraph, InferenceRequest, InferenceResponse, NodeResult, NodeSpec, TraceEvent } from './types'

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((res, rej) => {
    const t = setTimeout(res, ms)
    signal.addEventListener('abort', () => { clearTimeout(t); rej(new DOMException('aborted', 'AbortError')) })
  })

const n = (id: string, kind: NodeSpec['kind'], component: string, label: string, depends_on: string[] = []): NodeSpec =>
  ({ id, kind, component, depends_on, params: {}, label })

const profile = (q: string): ComplexityProfile => {
  const hard = /medic|dose|mg|patient|diagnos|symptom|multi|compare|who|which|how many|then/i.test(q) || q.length > 90
  return {
    difficulty: hard ? 0.72 : 0.22, risk: /medic|dose|mg|patient|diagnos/i.test(q) ? 0.88 : 0.08,
    needs_retrieval: hard ? 0.81 : 0.1, needs_tool: /\d+\s*[x*+/-]\s*\d+|how many|calculate/i.test(q) ? 0.7 : 0.05,
    task_type: hard ? 'retrieval' : 'chat', tool_hint: null,
    risk_domain: /medic|dose|mg|patient|diagnos/i.test(q) ? 'medical' : null,
    modalities: ['text'], signals: { length: 0.4, entity_count: 0.6, question_depth: 0.7 }, estimator_ms: 3.8,
  }
}

const g1: ExecutionGraph = {
  pathway: 'direct_small', tier: 0, answer_node: 'gen',
  nodes: [n('gen', 'llm', 'llm.small', 'Small LLM draft')],
  rationale: 'Estimated difficulty is low; start with the cheapest path and escalate only if confidence is low.',
  est_latency_ms: 450, est_cost_usd: 0.00002,
}
const g2: ExecutionGraph = {
  pathway: 'verified_large', tier: 8, answer_node: 'agg',
  nodes: [
    n('ret', 'retriever', 'retriever.bm25', 'Retrieve top-4 passages'),
    n('calc', 'tool', 'tool.calculator', 'Calculator', []),
    n('gen', 'llm', 'llm.large', 'Large LLM (grounded)', ['ret', 'calc']),
    n('ver', 'verifier', 'llm.verifier', 'Verify claims vs sources', ['gen', 'ret']),
    n('agg', 'aggregator', 'agg.select', 'Select verified answer', ['gen', 'ver']),
  ],
  rationale: 'Draft was unreliable and risk is high: ground with retrieval, use the large model, then verify.',
  est_latency_ms: 3200, est_cost_usd: 0.0041,
}

const res = (id: string, kind: NodeSpec['kind'], component: string, ms: number, ti: number, to: number, cost: number, model: string | null, output: unknown): NodeResult =>
  ({ node_id: id, component, kind, output, ok: true, latency_ms: ms, tokens_in: ti, tokens_out: to, cost_usd: cost, model, provider: 'mock', meta: {} })

export async function mockStream(req: InferenceRequest, emit: (e: TraceEvent) => void, signal: AbortSignal) {
  const rid = req.request_id ?? 'mock' + Math.random().toString(36).slice(2, 8)
  const ev = (type: TraceEvent['type'], data: any) => emit({ type, request_id: rid, data, ts: Date.now() / 1000 })
  const fixed = req.mode !== 'adaptive'
  const speed = fixed ? 1.2 : 1
  const w = (ms: number) => sleep(ms * speed, signal)
  const prof = profile(req.query)
  const budget_left = { latency_ms: req.budget.max_latency_ms, cost_usd: req.budget.max_cost_usd, tokens: 6000 }

  await w(250)
  ev('estimate', { profile: prof })
  await w(350)

  const answerFinal = `**Short answer:** the recommended maximum is *4 g per 24 hours* for healthy adults, according to the retrieved guideline.\n\n- Source 1 states the daily limit explicitly.\n- Source 2 notes a lower ceiling for patients with liver conditions.\n\n> This is general information, not medical advice. Consult a clinician for personal dosing.\n\nInline math check: \`4 g / 4 doses = 1 g per dose\`.`

  if (fixed) {
    const large = req.mode === 'fixed_large' || req.mode === 'fixed_ensemble'
    const g: ExecutionGraph = {
      pathway: req.mode, tier: large ? 6 : 1, answer_node: 'gen', rationale: 'Fixed pipeline baseline: same path for every input.',
      nodes: req.mode === 'fixed_rag' || req.mode === 'fixed_ensemble'
        ? [n('ret', 'retriever', 'retriever.bm25', 'Retrieve top-4'), n('gen', 'llm', large ? 'llm.large' : 'llm.medium', large ? 'Large LLM' : 'Medium LLM', ['ret'])]
        : [n('gen', 'llm', large ? 'llm.large' : 'llm.small', large ? 'Large LLM' : 'Small LLM')],
      est_latency_ms: 2800, est_cost_usd: 0.0052,
    }
    ev('plan', { attempt: 1, graph: g, budget_left })
    for (const node of g.nodes) {
      await w(150); ev('node_start', { attempt: 1, node_id: node.id, component: node.component, kind: node.kind, label: node.label })
      await w(node.kind === 'retriever' ? 300 : 1700)
      ev('node_end', { attempt: 1, result: res(node.id, node.kind, node.component, node.kind === 'retriever' ? 310 : 2480, 900, 220, node.kind === 'retriever' ? 0 : 0.0052, large ? 'llama-3.3-70b' : 'llama-3.1-8b', node.kind === 'retriever' ? [{ doc: 'guideline.md', score: 0.82 }] : answerFinal) })
    }
    ev('confidence', { attempt: 1, report: { score: 0.81, signals: { logprob: 0.79 }, passed: true, reason: 'fixed pipeline' } })
    await w(200)
    const response: InferenceResponse = {
      request_id: rid, answer: answerFinal, profile: prof, final_confidence: 0.81, stop_reason: 'fixed', mode: req.mode,
      total_latency_ms: 2790, total_cost_usd: 0.0052, total_tokens: 1120,
      attempts: [{ attempt: 1, graph: g, results: [], answer: answerFinal, confidence: { score: 0.81, signals: {}, passed: true, reason: '' }, latency_ms: 2790, cost_usd: 0.0052, tokens: 1120 }],
    }
    ev('final', { response })
    return
  }

  // ---- Attempt 1: cheap path, low confidence
  ev('plan', { attempt: 1, graph: g1, budget_left })
  await w(250)
  ev('node_start', { attempt: 1, node_id: 'gen', component: 'llm.small', kind: 'llm', label: g1.nodes[0].label })
  await w(900)
  const r1 = res('gen', 'llm', 'llm.small', 612, 180, 64, 0.000021, 'llama-3.1-8b-instant', 'Probably around 4 grams, but I am not sure about the exact guideline...')
  ev('node_end', { attempt: 1, result: r1 })
  await w(350)
  const lowConf = { score: 0.41, signals: { logprob_mean: 0.52, hedging: 0.31, self_consistency: 0.38, risk_penalty: 0.2 }, passed: false, reason: 'Below target 0.75 and risk=0.88 requires verified evidence' }
  ev('confidence', { attempt: 1, report: lowConf })
  await w(500)
  ev('escalate', { from_attempt: 1, reason: 'low confidence (0.41 < 0.75) in high-risk medical domain', next_pathway: 'verified_large' })
  await w(450)

  // ---- Attempt 2
  ev('plan', { attempt: 2, graph: g2, budget_left: { ...budget_left, latency_ms: budget_left.latency_ms - 640 } })
  await w(300)
  const start = (id: string) => { const nd = g2.nodes.find(x => x.id === id)!; ev('node_start', { attempt: 2, node_id: id, component: nd.component, kind: nd.kind, label: nd.label }) }
  start('ret'); start('calc')
  await w(700)
  ev('node_end', { attempt: 2, result: res('calc', 'tool', 'tool.calculator', 4, 0, 0, 0, 'python', '1.0') })
  await w(400)
  ev('node_end', { attempt: 2, result: res('ret', 'retriever', 'retriever.bm25', 212, 0, 0, 0, 'bm25', [{ doc: 'acetaminophen_guideline.md', score: 0.91 }, { doc: 'hepatic_notes.md', score: 0.77 }]) })
  await w(250); start('gen')
  await w(1700)
  ev('node_end', { attempt: 2, result: res('gen', 'llm', 'llm.large', 1480, 1210, 240, 0.00287, 'llama-3.3-70b-versatile', answerFinal) })
  await w(250); start('ver')
  await w(900)
  ev('node_end', { attempt: 2, result: res('ver', 'verifier', 'llm.verifier', 640, 700, 40, 0.00041, 'llama-3.1-8b-instant', { supported: 0.94, unsupported_claims: 0 }) })
  await w(200); start('agg')
  await w(300)
  ev('node_end', { attempt: 2, result: res('agg', 'aggregator', 'agg.select', 3, 0, 0, 0, null, answerFinal) })
  await w(400)
  const okConf = { score: 0.91, signals: { logprob_mean: 0.88, verifier_support: 0.94, self_consistency: 0.9, retrieval_score: 0.91, risk_penalty: 0.0 }, passed: true, reason: 'Verifier supports all claims; above target 0.75' }
  ev('confidence', { attempt: 2, report: okConf })
  await w(350)
  const response: InferenceResponse = {
    request_id: rid, answer: answerFinal, profile: prof, final_confidence: 0.91, stop_reason: 'confident', mode: 'adaptive',
    total_latency_ms: 3140, total_cost_usd: 0.003301, total_tokens: 2434,
    attempts: [
      { attempt: 1, graph: g1, results: [r1], answer: r1.output as string, confidence: lowConf, latency_ms: 612, cost_usd: 0.000021, tokens: 244 },
      { attempt: 2, graph: g2, results: [], answer: answerFinal, confidence: okConf, latency_ms: 2528, cost_usd: 0.00328, tokens: 2190 },
    ],
  }
  ev('final', { response })
}

export const mockStats = () => ({
  requests: 148, avg_latency_ms: 1320, avg_cost_usd: 0.00052, avg_confidence: 0.84,
  pathway_counts: { direct_small: 61, rag_medium: 32, direct_medium: 24, verified_large: 16, tool_small: 9, ensemble_verified: 6 },
  escalation_rate: 0.19, est_savings_vs_large_pct: 71.4,
})
