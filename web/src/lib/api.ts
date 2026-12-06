import { isMock, mockBenchmark, mockCatalog, mockPolicy, mockStatsApi } from './mockData'
import type {
  BenchSummary, Catalog, Example, InferenceRequest, InferenceResponse, Policy, Stats, TraceEvent,
} from './types'

export class ApiError extends Error {
  status: number
  constructor(message: string, status: number) { super(message); this.status = status }
}

async function getJson<T>(path: string): Promise<T> {
  const r = await fetch(path)
  if (!r.ok) throw new ApiError(`${path} → ${r.status}`, r.status)
  return r.json() as Promise<T>
}

export const api = {
  catalog: () => isMock() ? mockCatalog() : getJson<Catalog>('/api/catalog'),
  stats: () => isMock() ? mockStatsApi() : getJson<Stats>('/api/stats'),
  policy: () => isMock() ? mockPolicy() : getJson<Policy>('/api/policy'),
  benchmark: () => isMock() ? mockBenchmark() : getJson<BenchSummary>('/api/benchmark'),
  examples: () => getJson<Example[]>('/api/examples'),
  health: () => getJson<{ status: string; version: string }>('/api/health'),
  async infer(req: InferenceRequest): Promise<InferenceResponse> {
    const r = await fetch('/api/infer', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(req),
    })
    if (!r.ok) throw new ApiError(`/api/infer → ${r.status}`, r.status)
    return r.json()
  },
}

/** Parse an SSE stream delivered over POST. */
export async function streamInfer(
  req: InferenceRequest,
  onEvent: (e: TraceEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  const r = await fetch('/api/infer/stream', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
    body: JSON.stringify(req),
    signal,
  })
  if (!r.ok || !r.body) throw new ApiError(`/api/infer/stream → ${r.status}`, r.status)
  const reader = r.body.getReader()
  const dec = new TextDecoder()
  let buf = ''
  const flush = (block: string) => {
    let type = ''
    const dataLines: string[] = []
    for (const line of block.split(/\r?\n/)) {
      if (line.startsWith(':')) continue
      if (line.startsWith('event:')) type = line.slice(6).trim()
      else if (line.startsWith('data:')) dataLines.push(line.slice(5).replace(/^ /, ''))
    }
    if (!dataLines.length) return
    try {
      const ev = JSON.parse(dataLines.join('\n')) as TraceEvent
      if (!ev.type && type) ev.type = type as TraceEvent['type']
      onEvent(ev)
    } catch { /* ignore malformed frame */ }
  }
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    buf += dec.decode(value, { stream: true })
    let m: RegExpExecArray | null
    while ((m = /\r?\n\r?\n/.exec(buf))) {
      const block = buf.slice(0, m.index)
      buf = buf.slice(m.index + m[0].length)
      flush(block)
    }
  }
  if (buf.trim()) flush(buf)
}
