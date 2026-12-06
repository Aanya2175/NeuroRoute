import { ArrowRight, ArrowDown, Cpu, Gauge, GitBranch, Inbox, Play, RotateCcw, ShieldCheck, Sparkles } from 'lucide-react'
import { api } from '../lib/api'
import { useAsync } from '../lib/usePoll'
import { useToast } from '../components/Toast'
import { Badge, Card, Empty, Skeleton } from '../components/ui'

const STAGES = [
  { icon: Inbox, t: 'Input', d: 'Text, image or audio plus a budget: latency, cost, confidence target.' },
  { icon: Gauge, t: 'Complexity Estimator', d: 'Fast scores for difficulty, risk, retrieval and tool need.' },
  { icon: GitBranch, t: 'Graph Generation', d: 'The router picks a pathway and builds a DAG of models and tools.' },
  { icon: Play, t: 'Execution', d: 'Independent nodes run in parallel; results stream to the UI.' },
  { icon: ShieldCheck, t: 'Confidence Check', d: 'Calibrated score from logprobs, verifier and consistency.' },
  { icon: Sparkles, t: 'Escalate or Stop', d: 'Low confidence climbs a tier within budget; otherwise answer.' },
]

export default function System() {
  const toast = useToast()
  const { data, loading } = useAsync(api.catalog, undefined, e => toast(`Catalog: ${e.message}`))
  const tiers = Object.entries(data?.tiers ?? {})
  const comps = Object.entries(data?.components ?? {})

  return (
    <div className="space-y-4">
      <Card title="How it works">
        <div className="grid grid-cols-1 items-stretch gap-2 md:grid-cols-6">
          {STAGES.map((s, i) => (
            <div key={s.t} className="relative">
              <div className="h-full rounded-lg border border-line bg-panel2 p-3">
                <div className="mb-2 flex items-center gap-2"><span className="mono text-[10px] text-ink-mute">0{i + 1}</span><s.icon size={15} className="text-accent" /></div>
                <div className="text-xs font-semibold text-ink">{s.t}</div>
                <div className="mt-1 text-[11px] leading-relaxed text-ink-mute">{s.d}</div>
              </div>
              {i < STAGES.length - 1 && <ArrowRight size={14} className="absolute -right-2.5 top-1/2 z-10 hidden -translate-y-1/2 text-[#4a5060] md:block" />}
              {i < STAGES.length - 1 && <ArrowDown size={14} className="mx-auto my-0.5 text-[#4a5060] md:hidden" />}
            </div>
          ))}
        </div>
        <div className="mt-3 flex items-center gap-2 rounded-lg border border-dashed border-accent/30 bg-accent-soft px-3 py-2 text-xs text-ink-dim">
          <RotateCcw size={13} className="text-accent" /> Feedback loop: observed cost and quality become a reward that updates the routing policy (contextual bandit), so the next similar input takes a cheaper or safer path.
        </div>
      </Card>

      <Card title="Model tiers">
        {loading ? <Skeleton className="h-40" /> : !tiers.length ? <Empty title="Catalog unavailable" hint="Could not load /api/catalog." icon={<Cpu size={28} />} /> : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {tiers.map(([tier, t]) => (
              <div key={tier} className={`rounded-lg border p-3 ${t ? 'border-line bg-panel2' : 'border-dashed border-line opacity-60'}`}>
                <div className="flex items-center justify-between"><span className="card-title">{tier}</span>{t ? (t.free ? <Badge tone="accent">free tier</Badge> : <Badge>paid</Badge>) : <Badge>not configured</Badge>}</div>
                {t ? <>
                  <div className="mono mt-2 truncate text-sm text-ink" title={t.model}>{t.model}</div>
                  <div className="mono mt-1 text-[11px] text-ink-mute">{t.provider}{t.params_b ? ` · ${t.params_b}B params` : ''}</div>
                  <div className="mono mt-2 text-[11px] text-ink-dim">${t.price_in}/M in · ${t.price_out}/M out</div>
                </> : <div className="mt-2 text-xs text-ink-mute">No model bound.</div>}
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card title="Registered components">
        {loading ? <Skeleton className="h-40" /> : !comps.length ? <Empty title="No components" /> : (
          <div className="divide-y divide-line">
            {comps.map(([k, c]) => (
              <div key={k} className="flex items-center gap-4 py-2.5 text-xs">
                <span className="mono w-44 shrink-0 text-accent">{k}</span>
                <span className="flex-1 text-ink-dim">{c.description}</span>
                <span className="mono shrink-0 text-ink-mute">~{c.nominal_ms} ms</span>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  )
}
