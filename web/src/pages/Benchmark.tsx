import { useMemo } from 'react'
import { Bar, BarChart, CartesianGrid, Cell, Legend, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis, ZAxis } from 'recharts'
import { BarChart3, RefreshCw } from 'lucide-react'
import { api, ApiError } from '../lib/api'
import { useAsync } from '../lib/usePoll'
import { useToast } from '../components/Toast'
import { Card, Empty, Skeleton, Stat } from '../components/ui'
import { fmtCost, fmtMs, fmtPct, modeLabel } from '../lib/format'
import type { BenchStats } from '../lib/types'

const ACCENT = '#6ee7b7', GREY = '#6b7280'
const GREYS = ['#6b7280', '#8b93a3', '#a3aab8', '#555c6b']
const tip = { contentStyle: { background: '#161920', border: '1px solid #23262f', borderRadius: 8, fontSize: 12 }, labelStyle: { color: '#9aa0ad' }, itemStyle: { color: '#e6e8ee' } }
const axis = { stroke: '#646b79', fontSize: 11, tickLine: false, axisLine: { stroke: '#23262f' } }

export default function Benchmark() {
  const toast = useToast()
  const { data, error, loading, reload } = useAsync(api.benchmark, undefined, e => { if (!(e instanceof ApiError && e.status === 404)) toast(`Benchmark: ${e.message}`) })

  const modes = useMemo(() => Object.entries(data?.modes ?? {}).filter(([, m]) => m?.overall), [data])
  const adaptive = data?.modes?.adaptive?.overall
  const large = data?.modes?.fixed_large?.overall

  if (loading) return <div className="space-y-4"><div className="grid grid-cols-4 gap-4">{[0, 1, 2, 3].map(i => <Skeleton key={i} className="h-24" />)}</div><Skeleton className="h-80" /></div>
  if (error || !modes.length) {
    return (
      <Card><Empty icon={<BarChart3 size={30} />} title="No benchmark results yet"
        hint={<>Run the evaluation harness to generate <span className="mono">eval/results/summary.json</span>, then refresh.<div className="mt-3"><button className="btn mx-auto" onClick={() => void reload()}><RefreshCw size={14} /> Retry</button></div></>} /></Card>
    )
  }

  const delta = (a?: number, b?: number, invert = false) => a == null || b == null || b === 0 ? null : (invert ? (1 - a / b) : (a / b - 1)) * 100
  const accDelta = adaptive?.accuracy != null && large?.accuracy != null ? (adaptive.accuracy - large.accuracy) * 100 : null
  const costRed = delta(adaptive?.avg_cost_usd, large?.avg_cost_usd, true)
  const latRed = delta(adaptive?.avg_latency_ms, large?.avg_latency_ms, true)
  const sgn = (v: number | null, suf: string) => v == null ? '–' : `${v >= 0 ? '+' : ''}${v.toFixed(1)}${suf}`

  const pts = modes.map(([k, m]) => ({ mode: k, name: modeLabel(k), acc: (m.overall!.accuracy ?? 0) * 100, cost: m.overall!.avg_cost_usd ?? 0, lat: m.overall!.avg_latency_ms ?? 0, adaptive: k === 'adaptive' }))
  const colorOf = (k: string, i: number) => k === 'adaptive' ? ACCENT : k === 'adaptive_eco' ? '#A78BFA' : GREYS[i % GREYS.length]

  const cats = Array.from(new Set(modes.flatMap(([, m]) => Object.keys(m.per_category ?? {}))))
  const catData = cats.map(c => Object.fromEntries([['cat', c], ...modes.map(([k, m]) => [k, (m.per_category?.[c]?.accuracy ?? 0) * 100])]))
  const pathways = Object.entries(data?.modes?.adaptive?.pathway_counts ?? {}).sort((a, b) => b[1] - a[1]).map(([name, count]) => ({ name, count }))

  const scatter = (xKey: 'cost' | 'lat', xName: string, xFmt: (v: number) => string) => (
    <ResponsiveContainer width="100%" height={260}>
      <ScatterChart margin={{ top: 10, right: 20, bottom: 20, left: 0 }}>
        <CartesianGrid stroke="#1b1e26" />
        <XAxis type="number" dataKey={xKey} name={xName} {...axis} tickFormatter={xFmt} />
        <YAxis type="number" dataKey="acc" name="Accuracy" unit="%" domain={[0, 100]} {...axis} />
        <ZAxis range={[110, 110]} />
        <Tooltip {...tip} cursor={{ stroke: '#2a2e38' }} formatter={(v: any, n: string) => n === 'Accuracy' ? `${Number(v).toFixed(1)}%` : xFmt(Number(v))} />
        {pts.map((p, i) => <Scatter isAnimationActive={false} key={p.mode} name={p.name} data={[p]} fill={colorOf(p.mode, i)} />)}
        <Legend wrapperStyle={{ fontSize: 11 }} />
      </ScatterChart>
    </ResponsiveContainer>
  )

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Card><Stat label="Accuracy vs fixed large" value={sgn(accDelta, ' pp')} accent sub={`${fmtPct(adaptive?.accuracy)} vs ${fmtPct(large?.accuracy)}`} /></Card>
        <Card><Stat label="Cost vs fixed large" value={costRed == null ? '–' : `${costRed >= 0 ? '−' : '+'}${Math.abs(costRed).toFixed(0)}%`} accent={costRed != null && costRed >= 0} sub={`${fmtCost(adaptive?.avg_cost_usd)} vs ${fmtCost(large?.avg_cost_usd)} / req`} /></Card>
        <Card><Stat label="Latency vs fixed large" value={latRed == null ? '–' : `${latRed >= 0 ? '−' : '+'}${Math.abs(latRed).toFixed(0)}%`} accent={latRed != null && latRed >= 0} sub={`${fmtMs(adaptive?.avg_latency_ms)} vs ${fmtMs(large?.avg_latency_ms)}`} /></Card>
        <Card><Stat label="Escalation rate" value={fmtPct(adaptive?.escalation_rate, 0)} sub={`${adaptive?.n ?? '–'} test cases`} /></Card>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card title="Accuracy vs avg cost per request (Pareto)">{scatter('cost', 'Avg cost / request ($)', v => v.toFixed(4))}</Card>
        <Card title="Accuracy vs avg latency (ms)">{scatter('lat', 'Avg latency (ms)', v => `${Math.round(v)}`)}</Card>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card title="Accuracy by category" className="lg:col-span-2">
          {catData.length === 0 ? <Empty title="No per-category data" /> : (
            <ResponsiveContainer width="100%" height={280}>
              <BarChart data={catData} margin={{ top: 5, right: 10, bottom: 5, left: 0 }}>
                <CartesianGrid stroke="#1b1e26" vertical={false} />
                <XAxis dataKey="cat" {...axis} /><YAxis domain={[0, 100]} unit="%" {...axis} />
                <Tooltip {...tip} cursor={{ fill: '#ffffff08' }} formatter={(v: any) => `${Number(v).toFixed(1)}%`} />
                <Legend wrapperStyle={{ fontSize: 11 }} formatter={(v: string) => modeLabel(v)} />
                {modes.map(([k], i) => <Bar key={k} isAnimationActive={false} dataKey={k} name={k} fill={colorOf(k, i)} radius={[3, 3, 0, 0]} />)}
              </BarChart>
            </ResponsiveContainer>
          )}
        </Card>
        <Card title="NeuroRoute pathway distribution">
          {pathways.length === 0 ? <Empty title="No pathway counts" /> : (
            <ResponsiveContainer width="100%" height={280}>
              <BarChart data={pathways} layout="vertical" margin={{ left: 20, right: 10 }}>
                <CartesianGrid stroke="#1b1e26" horizontal={false} />
                <XAxis type="number" {...axis} /><YAxis type="category" dataKey="name" width={110} {...axis} />
                <Tooltip {...tip} cursor={{ fill: '#ffffff08' }} />
                <Bar isAnimationActive={false} dataKey="count" radius={[0, 3, 3, 0]}>{pathways.map((p, i) => <Cell key={p.name} fill={i === 0 ? ACCENT : '#3f8f74'} />)}</Bar>
              </BarChart>
            </ResponsiveContainer>
          )}
        </Card>
      </div>

      <Card title="All modes">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead><tr className="border-b border-line text-ink-mute">
              {['Mode', 'N', 'Accuracy', 'Avg latency', 'p50', 'p95', 'Avg cost', 'Total cost', 'Avg tokens', 'Escalation'].map(h => <th key={h} className="px-2 py-2 font-medium">{h}</th>)}
            </tr></thead>
            <tbody className="mono">
              {modes.map(([k, m]) => { const o = m.overall as BenchStats; return (
                <tr key={k} className={`border-b border-line/60 ${k === 'adaptive' ? 'bg-accent-soft text-accent' : 'text-ink-dim'}`}>
                  <td className="px-2 py-2 font-sans font-medium">{modeLabel(k)}</td>
                  <td className="px-2">{o.n ?? '–'}</td><td className="px-2">{fmtPct(o.accuracy)}</td>
                  <td className="px-2">{fmtMs(o.avg_latency_ms)}</td><td className="px-2">{fmtMs(o.p50_latency_ms)}</td><td className="px-2">{fmtMs(o.p95_latency_ms)}</td>
                  <td className="px-2">{fmtCost(o.avg_cost_usd)}</td><td className="px-2">{fmtCost(o.total_cost_usd)}</td>
                  <td className="px-2">{o.avg_tokens != null ? Math.round(o.avg_tokens) : '–'}</td><td className="px-2">{fmtPct(o.escalation_rate, 0)}</td>
                </tr>) })}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  )
}
