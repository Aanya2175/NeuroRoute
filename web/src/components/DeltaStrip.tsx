import { ArrowDownRight, ArrowUpRight, Equal, Scale } from 'lucide-react'
import type { RunState } from '../lib/types'

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

export function DeltaStrip({ a, b, baseline }: { a: RunState; b: RunState; baseline: string }) {
  const ra = a.response, rb = b.response
  if (!ra || !rb) return null
  const costPct = rb.total_cost_usd > 0 ? (1 - ra.total_cost_usd / rb.total_cost_usd) * 100 : null
  const dMs = ra.total_latency_ms - rb.total_latency_ms
  const same = norm(ra.answer) === norm(rb.answer)
  const Item = ({ good, children }: { good: boolean; children: React.ReactNode }) => (
    <span className={`flex items-center gap-1.5 ${good ? 'text-accent' : 'text-amber-300'}`}>{children}</span>
  )
  return (
    <div className="fade-up card flex flex-wrap items-center gap-x-6 gap-y-2 border-accent/30 bg-accent-soft px-4 py-3 text-sm">
      <span className="flex items-center gap-1.5 font-medium text-ink"><Scale size={15} className="text-accent" /> NeuroRoute vs {baseline.replace('_', ' ')}</span>
      {costPct == null ? <span className="text-ink-dim">cost: n/a (baseline free)</span> : (
        <Item good={costPct >= 0}>{costPct >= 0 ? <ArrowDownRight size={15} /> : <ArrowUpRight size={15} />}<b className="mono">{Math.abs(costPct).toFixed(0)}%</b> {costPct >= 0 ? 'less' : 'more'} cost</Item>
      )}
      <Item good={dMs <= 0}>{dMs <= 0 ? <ArrowDownRight size={15} /> : <ArrowUpRight size={15} />}<b className="mono">{Math.abs(Math.round(dMs))} ms</b> {dMs <= 0 ? 'faster' : 'slower'}</Item>
      <Item good={same}><Equal size={15} />{same ? 'same answer' : 'different answer'}</Item>
      <span className="mono ml-auto text-[11px] text-ink-mute">confidence {ra.final_confidence.toFixed(2)} vs {rb.final_confidence.toFixed(2)}</span>
    </div>
  )
}
