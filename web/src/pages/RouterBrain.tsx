import { Brain } from 'lucide-react'
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { api } from '../lib/api'
import { useAsync } from '../lib/usePoll'
import { useToast } from '../components/Toast'
import { Card, Empty, Skeleton, Stat } from '../components/ui'
import { fmtCost, fmtMs, fmtPct } from '../lib/format'

const tip = { contentStyle: { background: '#161920', border: '1px solid #23262f', borderRadius: 8, fontSize: 12 }, labelStyle: { color: '#9aa0ad' }, itemStyle: { color: '#e6e8ee' } }
const axis = { stroke: '#646b79', fontSize: 11, tickLine: false, axisLine: { stroke: '#23262f' } }

export default function RouterBrain() {
  const toast = useToast()
  const stats = useAsync(api.stats, 5000, e => toast(`Stats: ${e.message}`))
  const policy = useAsync(api.policy, 5000, e => toast(`Policy: ${e.message}`))
  const s = stats.data, p = policy.data
  const arms = [...(p?.arms ?? [])]
  const maxPulls = Math.max(1, ...arms.map(a => a.pulls))
  const bestArm = arms.filter(a => a.pulls > 0).sort((a, b) => b.mean_reward - a.mean_reward)[0]
  const counts = Object.entries(s?.pathway_counts ?? {}).sort((a, b) => b[1] - a[1]).map(([name, count]) => ({ name, count }))

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-sm text-ink-dim">A contextual bandit learns which pathway pays off for each kind of input, from cost and quality feedback.</p>
        <span className="mono flex items-center gap-1.5 text-[11px] text-ink-mute"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-accent" />live · 5 s</span>
      </div>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-6">
        {stats.loading ? [0, 1, 2, 3, 4, 5].map(i => <Skeleton key={i} className="h-24" />) : <>
          <Card><Stat label="Requests" value={s ? s.requests.toLocaleString() : '–'} /></Card>
          <Card><Stat label="Avg latency" value={fmtMs(s?.avg_latency_ms)} /></Card>
          <Card><Stat label="Avg cost" value={fmtCost(s?.avg_cost_usd)} /></Card>
          <Card><Stat label="Avg confidence" value={s && s.avg_confidence != null ? s.avg_confidence.toFixed(2) : '–'} /></Card>
          <Card><Stat label="Escalation rate" value={fmtPct(s?.escalation_rate, 0)} /></Card>
          <Card><Stat label="Est. savings vs large" value={s && s.est_savings_vs_large_pct != null ? `${s.est_savings_vs_large_pct.toFixed(0)}%` : '–'} accent /></Card>
        </>}
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card title="Policy arms" right={p && <span className="mono text-[11px] text-ink-mute">{p.total_updates} updates{bestArm ? ` · best: ${bestArm.pathway}` : ''}</span>}>
          {policy.loading ? <Skeleton className="h-64" /> : !arms.length ? <Empty icon={<Brain size={28} />} title="Policy has no data yet" hint="Send some requests in the Playground; every run feeds a reward back to the router." /> : (
            <div className="space-y-2.5">
              {arms.map(a => (
                <div key={a.pathway} className="grid grid-cols-[130px_1fr_90px] items-center gap-3 text-xs">
                  <span className={`mono truncate ${bestArm?.pathway === a.pathway ? 'text-accent' : 'text-ink-dim'}`}>{a.pathway}</span>
                  <div className="space-y-1">
                    <div className="h-1.5 overflow-hidden rounded-full bg-[#1b1e26]"><div className="h-full rounded-full bg-accent transition-all duration-700" style={{ width: `${Math.max(0, Math.min(1, a.mean_reward)) * 100}%` }} /></div>
                    <div className="h-1 overflow-hidden rounded-full bg-[#1b1e26]"><div className="h-full rounded-full bg-[#5b6275] transition-all duration-700" style={{ width: `${(a.pulls / maxPulls) * 100}%` }} /></div>
                  </div>
                  <span className="mono text-right text-ink-dim">{a.mean_reward == null ? '–' : a.mean_reward.toFixed(2)} · {a.pulls}×</span>
                </div>
              ))}
              <div className="flex gap-4 pt-1 text-[10px] text-ink-mute"><span><i className="mr-1 inline-block h-1.5 w-3 rounded bg-accent" />mean reward</span><span><i className="mr-1 inline-block h-1.5 w-3 rounded bg-[#5b6275]" />pulls</span></div>
            </div>
          )}
        </Card>
        <Card title="Pathway usage">
          {stats.loading ? <Skeleton className="h-64" /> : !counts.length ? <Empty title="No requests yet" /> : (
            <ResponsiveContainer width="100%" height={Math.max(220, counts.length * 34)}>
              <BarChart data={counts} layout="vertical" margin={{ left: 20, right: 10 }}>
                <CartesianGrid stroke="#1b1e26" horizontal={false} />
                <XAxis type="number" {...axis} allowDecimals={false} /><YAxis type="category" dataKey="name" width={120} {...axis} />
                <Tooltip {...tip} cursor={{ fill: '#ffffff08' }} />
                <Bar isAnimationActive={false} dataKey="count" radius={[0, 3, 3, 0]}>{counts.map((c, i) => <Cell key={c.name} fill={i === 0 ? '#6ee7b7' : '#3f8f74'} />)}</Bar>
              </BarChart>
            </ResponsiveContainer>
          )}
        </Card>
      </div>
    </div>
  )
}
