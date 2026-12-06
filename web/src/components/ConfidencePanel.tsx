import { CheckCircle2, XCircle } from 'lucide-react'
import type { AttemptState } from '../lib/types'
import { Badge, Bar, Card } from './ui'

export function ConfidencePanel({ attempts, target }: { attempts: AttemptState[]; target: number }) {
  const withConf = attempts.filter(a => a.confidence)
  return (
    <Card title="Confidence check" right={<span className="mono text-[11px] text-ink-mute">threshold {target.toFixed(2)}</span>}>
      {!withConf.length ? <div className="py-5 text-xs text-ink-mute">Confidence is scored after each attempt finishes executing.</div> : (
        <div className="space-y-4">
          {withConf.map(a => {
            const c = a.confidence!
            return (
              <div key={a.attempt} className="fade-up space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-ink">Attempt {a.attempt} <span className="text-ink-mute">· {a.graph.pathway}</span></span>
                  {c.passed ? <Badge tone="good"><CheckCircle2 size={11} /> passed</Badge> : <Badge tone="warn"><XCircle size={11} /> below threshold</Badge>}
                </div>
                <div>
                  <div className="mb-1 flex items-end justify-between"><span className="mono text-2xl font-semibold" style={{ color: c.passed ? '#6ee7b7' : '#fcd34d' }}>{c.score.toFixed(2)}</span></div>
                  <Bar value={c.score} marker={target} color={c.passed ? 'bg-accent' : 'bg-amber-300'} />
                </div>
                <div className="space-y-1.5 rounded-lg bg-[#0d0f13] p-2.5">
                  {Object.entries(c.signals).map(([k, v]) => <Bar key={k} label={k.replace(/_/g, ' ')} value={Math.max(0, Math.min(1, v))} display={v.toFixed(2)} color="bg-[#5b6275]" />)}
                </div>
                {c.reason && <div className="text-[11px] leading-relaxed text-ink-mute">{c.reason}</div>}
              </div>
            )
          })}
        </div>
      )}
    </Card>
  )
}
