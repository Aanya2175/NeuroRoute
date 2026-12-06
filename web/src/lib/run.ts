import type { AttemptState, InferenceRequest, RunState, TraceEvent } from './types'
import { streamInfer } from './api'
import { mockStream } from './mock'
import { isMock } from './mockData'
import { fmtMs } from './format'

export const emptyRun = (): RunState => ({ status: 'idle', startedAt: 0, attempts: [], log: [], elapsedMs: 0 })

export function startRun(): RunState {
  return { ...emptyRun(), status: 'running', startedAt: performance.now() }
}

const short = (s: unknown, n = 80) => { const t = String(s ?? ''); return t.length > n ? t.slice(0, n) + '…' : t }

export function applyEvent(s: RunState, ev: TraceEvent): RunState {
  const d = ev.data ?? {}
  const t = performance.now() - s.startedAt
  const log = (text: string) => [...s.log, { t, type: ev.type, text }]
  switch (ev.type) {
    case 'estimate':
      return { ...s, profile: d.profile, log: log(`task=${d.profile?.task_type} difficulty=${d.profile?.difficulty?.toFixed?.(2)} risk=${d.profile?.risk?.toFixed?.(2)}`) }
    case 'plan': {
      const g = d.graph
      const nodes: AttemptState['nodes'] = {}
      for (const n of g.nodes) nodes[n.id] = { spec: n, status: 'pending' }
      const att: AttemptState = { attempt: d.attempt, graph: g, nodes, escalatedReason: d.attempt > 1 ? s.pendingReason : undefined }
      return { ...s, attempts: [...s.attempts, att], pendingReason: undefined, log: log(`attempt ${d.attempt} plan: ${g.pathway} (${g.nodes.length} nodes)`) }
    }
    case 'node_start':
    case 'node_end': {
      const attempts = s.attempts.map(a => {
        if (a.attempt !== d.attempt) return a
        const prev = a.nodes[ev.type === 'node_start' ? d.node_id : d.result?.node_id]
        if (!prev) return a
        if (ev.type === 'node_start') return { ...a, nodes: { ...a.nodes, [d.node_id]: { ...prev, status: 'running' as const } } }
        const r = d.result
        return { ...a, nodes: { ...a.nodes, [r.node_id]: { ...prev, status: r.ok === false ? 'failed' as const : 'done' as const, result: r } } }
      })
      const text = ev.type === 'node_start' ? `▶ ${d.label || d.node_id} (${d.component})` : `✓ ${d.result?.node_id} ${fmtMs(d.result?.latency_ms)}${d.result?.ok === false ? ' FAILED' : ''}`
      return { ...s, attempts, log: log(text) }
    }
    case 'confidence': {
      const attempts = s.attempts.map(a => a.attempt === d.attempt ? { ...a, confidence: d.report } : a)
      return { ...s, attempts, log: log(`confidence ${d.report?.score?.toFixed?.(2)} ${d.report?.passed ? 'PASSED' : 'below threshold'}`) }
    }
    case 'escalate': {
      const attempts = s.attempts.map(a => a.attempt === d.from_attempt ? { ...a, nextPathway: d.next_pathway } : a)
      return { ...s, attempts, pendingReason: d.reason, log: log(`escalate → ${d.next_pathway}: ${short(d.reason)}`) }
    }
    case 'final':
      return { ...s, response: d.response, status: 'done', elapsedMs: d.response?.total_latency_ms ?? t, log: log(`final · stop=${d.response?.stop_reason}`) }
    case 'error':
      return { ...s, status: 'error', error: d.message, log: log(`error: ${short(d.message, 140)}`) }
  }
  return s
}

export { isMock } from './mockData'

export async function runStream(req: InferenceRequest, onEvent: (e: TraceEvent) => void, signal: AbortSignal) {
  if (isMock()) return mockStream(req, onEvent, signal)
  return streamInfer(req, onEvent, signal)
}
