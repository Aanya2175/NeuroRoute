import type { RunState } from '../lib/types'
import { Card } from './ui'
import { Meters } from './Meters'
import { ComplexityCard } from './ComplexityCard'
import { GraphLegend, PathwayGraph } from './PathwayGraph'
import { ConfidencePanel } from './ConfidencePanel'
import { FinalAnswer } from './FinalAnswer'
import { EventLog } from './EventLog'
import { modeLabel } from '../lib/format'

export function RunView({ run, now, target, mode, compact, accent }: { run: RunState; now: number; target: number; mode: string; compact?: boolean; accent?: boolean }) {
  const running = run.status === 'running'
  const graph = (
    <Card title="Live pathway" right={<GraphLegend />}>
      <PathwayGraph attempts={run.attempts} running={running} />
      {run.attempts.length > 0 && run.attempts[run.attempts.length - 1].graph.rationale && (
        <p className="mt-2.5 text-[11px] leading-relaxed text-ink-mute"><span className="text-ink-dim">Planner: </span>{run.attempts[run.attempts.length - 1].graph.rationale}</p>
      )}
    </Card>
  )
  if (compact) {
    return (
      <div className="min-w-0 space-y-4">
        <div className={`flex items-center gap-2 text-sm font-semibold ${accent ? 'text-accent' : 'text-ink-dim'}`}>
          <span className={`h-2 w-2 rounded-full ${accent ? 'bg-accent' : 'bg-[#6b7280]'}`} />{modeLabel(mode)}
        </div>
        <Meters run={run} now={now} accent={accent} />
        {accent && <ComplexityCard profile={run.profile} loading={running} />}
        {graph}
        <ConfidencePanel attempts={run.attempts} target={target} />
        <FinalAnswer run={run} />
        <EventLog log={run.log} />
      </div>
    )
  }
  return (
    <div className="space-y-4">
      <Meters run={run} now={now} accent />
      {graph}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <div className="min-w-0 xl:col-span-2"><FinalAnswer run={run} /></div>
        <div className="min-w-0 space-y-4">
          <ComplexityCard profile={run.profile} loading={running} />
          <ConfidencePanel attempts={run.attempts} target={target} />
        </div>
      </div>
      <EventLog log={run.log} />
    </div>
  )
}
