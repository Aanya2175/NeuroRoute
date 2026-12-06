import type { RunState } from '../lib/types'
import { fmtCost, fmtMs } from '../lib/format'
import { Badge, Stat } from './ui'

const REF_PRICE = 0.0 // placeholder; reference cost computed from node results when free tier

export function totals(run: RunState, now: number) {
  const r = run.response
  if (r) return { latency: r.total_latency_ms, cost: r.total_cost_usd, tokens: r.total_tokens, attempts: r.attempts.length, stop: r.stop_reason, conf: r.final_confidence }
  let cost = 0, tokens = 0
  run.attempts.forEach(a => Object.values(a.nodes).forEach(n => { if (n.result) { cost += n.result.cost_usd; tokens += n.result.tokens_in + n.result.tokens_out } }))
  return { latency: run.status === 'running' ? now - run.startedAt : run.elapsedMs, cost, tokens, attempts: run.attempts.length, stop: undefined as string | undefined, conf: undefined as number | undefined }
}

const stopTone = (s?: string) => s === 'confident' ? 'good' : s === 'fixed' ? 'neutral' : s ? 'warn' : 'neutral'

export function Meters({ run, now, accent }: { run: RunState; now: number; accent?: boolean }) {
  const t = totals(run, now)
  // reference price: tokens priced at a nominal large-model rate, shown when the actual cost is ~0 (free tier)
  const ref = t.tokens * 0.6e-6 + REF_PRICE
  const free = run.status === 'done' && t.cost === 0
  return (
    <div className="card grid grid-cols-2 gap-4 p-4 sm:grid-cols-5">
      <Stat label="Latency" value={fmtMs(t.latency)} accent={accent} sub={run.status === 'running' ? 'live' : undefined} />
      <Stat label="Cost" value={free ? '$0 (free tier)' : fmtCost(t.cost)} sub={free || t.cost === 0 ? `ref ${fmtCost(ref)}` : undefined} accent={accent} />
      <Stat label="Tokens" value={t.tokens.toLocaleString()} />
      <Stat label="Attempts" value={t.attempts || '–'} sub={t.attempts > 1 ? `${t.attempts - 1} escalation${t.attempts > 2 ? 's' : ''}` : undefined} />
      <div>
        <div className="card-title">Stop reason</div>
        <div className="mt-2">{t.stop ? <Badge tone={stopTone(t.stop) as any}>{t.stop}</Badge> : <span className="mono text-sm text-ink-mute">{run.status === 'running' ? 'running…' : '–'}</span>}</div>
        {t.conf != null && <div className="mono mt-1 text-[11px] text-ink-mute">confidence {t.conf.toFixed(2)}</div>}
      </div>
    </div>
  )
}
