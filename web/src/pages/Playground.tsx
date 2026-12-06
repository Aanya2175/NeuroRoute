import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../lib/api'
import { applyEvent, emptyRun, runStream, startRun } from '../lib/run'
import type { Example, InferenceRequest, Mode, RunState } from '../lib/types'
import { DEFAULT_BUDGET, FALLBACK_EXAMPLES, QueryPanel, type QueryState } from '../components/QueryPanel'
import { RunView } from '../components/RunView'
import { DeltaStrip } from '../components/DeltaStrip'
import { useToast } from '../components/Toast'

export default function Playground() {
  const toast = useToast()
  const [q, setQ] = useState<QueryState>({ query: '', image_b64: null, image_preview: null, audio_b64: null, audio_name: null, budget: DEFAULT_BUDGET, compare: false, baseline: 'fixed_large' })
  const [examples, setExamples] = useState<Example[]>(FALLBACK_EXAMPLES)
  const [a, setA] = useState<RunState>(emptyRun())
  const [b, setB] = useState<RunState>(emptyRun())
  const [shownCompare, setShownCompare] = useState(false)
  const [now, setNow] = useState(performance.now())
  const abort = useRef<AbortController | null>(null)
  const running = a.status === 'running' || b.status === 'running'

  useEffect(() => {
    api.examples().then(ex => { if (Array.isArray(ex) && ex.length) setExamples(ex) }).catch(() => { /* built-in fallback */ })
  }, [])
  useEffect(() => {
    if (!running) return
    const t = setInterval(() => setNow(performance.now()), 100)
    return () => clearInterval(t)
  }, [running])

  const launch = useCallback((mode: Mode, set: React.Dispatch<React.SetStateAction<RunState>>, signal: AbortSignal) => {
    const req: InferenceRequest = {
      query: q.query.trim(), image_b64: q.image_b64, audio_b64: q.audio_b64, budget: q.budget, mode,
      request_id: Math.random().toString(36).slice(2, 14),
    }
    set(startRun())
    return runStream(req, ev => set(s => applyEvent(s, ev)), signal)
      .then(() => set(s => s.status === 'running' ? { ...s, status: s.response ? 'done' : 'error', error: s.response ? undefined : 'Stream ended without a final answer.' } : s))
      .catch(err => {
        if ((err as Error).name === 'AbortError') { set(s => ({ ...s, status: 'idle' })); return }
        const msg = err instanceof Error ? err.message : String(err)
        set(s => ({ ...s, status: 'error', error: msg }))
        toast(`${mode === 'adaptive' ? 'NeuroRoute' : mode} request failed: ${msg}`)
      })
  }, [q, toast])

  const run = () => {
    if (!q.query.trim()) return
    abort.current?.abort()
    const ac = new AbortController(); abort.current = ac
    setShownCompare(q.compare)
    setB(emptyRun())
    void launch('adaptive', setA, ac.signal)
    if (q.compare) void launch(q.baseline, setB, ac.signal)
  }
  const stop = () => abort.current?.abort()
  // dev/demo helper: ?mock=1&autorun=1[&compare=1] prefills the medical example and runs once
  const auto = useRef(false)
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search)
    if (auto.current || !sp.has('autorun')) return
    auto.current = true
    const cmp = sp.has('compare')
    setQ(v => ({ ...v, query: FALLBACK_EXAMPLES[4].query, compare: cmp }))
    setTimeout(() => document.getElementById('run-btn')?.click(), 50)
  }, [])
  useEffect(() => () => abort.current?.abort(), [])

  // surface server-sent error events as toasts
  const lastErr = useRef<string>()
  useEffect(() => {
    if (a.error && a.error !== lastErr.current) { lastErr.current = a.error; toast(a.error) }
  }, [a.error, toast])

  const idle = a.status === 'idle' && b.status === 'idle'
  return (
    <div className="space-y-4">
      <QueryPanel value={q} onChange={setQ} examples={examples} running={running} onRun={run} onStop={stop} onError={m => toast(m)} />
      {shownCompare && <DeltaStrip a={a} b={b} baseline={q.baseline} />}
      {shownCompare ? (
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
          <RunView run={a} now={now} target={q.budget.target_confidence} mode="adaptive" compact accent />
          <RunView run={b} now={now} target={q.budget.target_confidence} mode={q.baseline} compact />
        </div>
      ) : (
        <RunView run={a} now={now} target={q.budget.target_confidence} mode="adaptive" />
      )}
      {idle && <p className="pb-4 text-center text-xs text-ink-mute">Pick an example above or type a question, then press Run to watch NeuroRoute design a pathway.</p>}
    </div>
  )
}
