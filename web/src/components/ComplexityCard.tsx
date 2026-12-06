import { Activity } from 'lucide-react'
import type { ComplexityProfile } from '../lib/types'
import { Bar, Card, Skeleton } from './ui'

const tone = (v: number, invert = false) => {
  const x = invert ? 1 - v : v
  return x > 0.66 ? 'bg-red-400' : x > 0.33 ? 'bg-amber-300' : 'bg-accent'
}

export function ComplexityCard({ profile, loading }: { profile?: ComplexityProfile; loading?: boolean }) {
  return (
    <Card title="Complexity profile" right={profile && <span className="mono text-[11px] text-ink-mute">estimated in {profile.estimator_ms.toFixed(1)} ms</span>}>
      {!profile ? (
        loading ? <div className="space-y-3"><Skeleton className="h-4" /><Skeleton className="h-4" /><Skeleton className="h-4" /><Skeleton className="h-4" /></div>
          : <div className="flex items-center gap-2 py-6 text-xs text-ink-mute"><Activity size={14} /> Run a query to see how NeuroRoute scores it.</div>
      ) : (
        <div className="fade-up space-y-3">
          <Bar label="Difficulty" value={profile.difficulty} color={tone(profile.difficulty)} />
          <Bar label="Risk" value={profile.risk} color={tone(profile.risk)} />
          <Bar label="Needs retrieval" value={profile.needs_retrieval} color="bg-sky-400" />
          <Bar label="Needs tool" value={profile.needs_tool} color="bg-amber-300" />
          <div className="flex flex-wrap gap-1.5 pt-1">
            <span className="chip text-accent">task: {profile.task_type}</span>
            {profile.risk_domain && <span className="chip border-red-500/30 text-red-300">risk: {profile.risk_domain}</span>}
            {profile.tool_hint && <span className="chip">tool: {profile.tool_hint}</span>}
            {profile.modalities.map(m => <span key={m} className="chip">{m}</span>)}
          </div>
        </div>
      )}
    </Card>
  )
}
