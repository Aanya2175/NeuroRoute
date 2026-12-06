import { useEffect, useMemo } from 'react'
import {
  Background, BackgroundVariant, Controls, Handle, MarkerType, Position, ReactFlow, ReactFlowProvider, useReactFlow,
  type Edge, type Node, type NodeProps,
} from '@xyflow/react'
import { AlertTriangle, ArrowRightFromLine, CheckCircle2, CircleDot, Loader2, MessageSquare } from 'lucide-react'
import type { AttemptState, NodeKind, NodeStatus } from '../lib/types'
import { KIND } from '../lib/kinds'
import { fmtMs } from '../lib/format'

const COLW = 212, ROWH = 88, NW = 182, LANE_PAD = 56

interface GNodeData extends Record<string, unknown> {
  kind: NodeKind; label: string; component: string; status: NodeStatus
  latency?: number; tokens?: number; model?: string | null; error?: string | null
}

function GNode({ data }: NodeProps<Node<GNodeData>>) {
  const k = KIND[data.kind]; const Icon = k.icon
  const st = data.status
  const border = st === 'failed' ? 'border-red-500/70' : st === 'running' ? 'border-accent' : st === 'done' ? 'border-[#343a48]' : 'border-line'
  return (
    <div className={`rounded-lg border bg-panel2 px-3 py-2 transition-all duration-500 ${border} ${st === 'running' ? 'node-running' : ''} ${st === 'pending' ? 'opacity-45' : 'opacity-100'}`} style={{ width: NW }}>
      <Handle type="target" position={Position.Left} className="!h-1.5 !w-1.5 !border-0 !bg-[#4a5060]" />
      <div className="flex items-center gap-2">
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md" style={{ background: k.color + '22', color: k.color }}><Icon size={14} /></span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-xs font-medium text-ink">{data.label || data.component}</div>
          <div className="truncate font-mono text-[10px] text-ink-mute">{data.component}</div>
        </div>
        {st === 'running' && <Loader2 size={13} className="animate-spin text-accent" />}
        {st === 'done' && <CheckCircle2 size={13} className="text-accent" />}
        {st === 'failed' && <AlertTriangle size={13} className="text-red-400" />}
      </div>
      {st === 'done' && (
        <div className="mono fade-up mt-1.5 flex items-center justify-between gap-2 whitespace-nowrap border-t border-line pt-1.5 text-[10px] text-ink-dim">
          <span>{fmtMs(data.latency)}</span>
          {!!data.tokens && <span>{data.tokens} tok</span>}
          {data.model && <span className="max-w-[80px] truncate text-ink-mute" title={data.model}>{data.model}</span>}
        </div>
      )}
      {st === 'failed' && <div className="mt-1 truncate text-[10px] text-red-300" title={data.error ?? ''}>{data.error ?? 'failed'}</div>}
      <Handle type="source" position={Position.Right} className="!h-1.5 !w-1.5 !border-0 !bg-[#4a5060]" />
    </div>
  )
}

function IONode({ data }: NodeProps<Node<{ kind: 'in' | 'out'; label: string; state: 'idle' | 'active' | 'pass' | 'fail' }>>) {
  const isIn = data.kind === 'in'
  const ring = data.state === 'pass' ? 'border-accent/70 text-accent' : data.state === 'fail' ? 'border-amber-400/60 text-amber-300' : data.state === 'active' ? 'border-accent/60 text-ink' : 'border-line text-ink-dim'
  return (
    <div className={`flex items-center gap-1.5 rounded-full border bg-panel px-3 py-1.5 text-[11px] font-medium ${ring}`}>
      <Handle type="target" position={Position.Left} className="!h-1.5 !w-1.5 !border-0 !bg-[#4a5060]" />
      {isIn ? <MessageSquare size={12} /> : <CircleDot size={12} />}
      {data.label}
      <Handle type="source" position={Position.Right} className="!h-1.5 !w-1.5 !border-0 !bg-[#4a5060]" />
    </div>
  )
}

function LaneLabel({ data }: NodeProps<Node<{ title: string; sub?: string; escalated: boolean; pathway: string }>>) {
  return (
    <div className="pointer-events-none flex w-[560px] items-center gap-2 overflow-hidden whitespace-nowrap">
      {data.escalated && <ArrowRightFromLine size={12} className="text-amber-300" />}
      <span className={`truncate text-[11px] font-semibold ${data.escalated ? 'text-amber-300' : 'text-ink'}`}>{data.title}</span>
      <span className="mono rounded border border-line bg-panel px-1.5 py-0.5 text-[10px] text-accent">{data.pathway}</span>
      {data.sub && <span className="max-w-[200px] truncate text-[10px] text-ink-mute">{data.sub}</span>}
    </div>
  )
}

const nodeTypes = { gnode: GNode, io: IONode, lane: LaneLabel }

function levels(a: AttemptState) {
  const lv: Record<string, number> = {}
  const byId = Object.fromEntries(a.graph.nodes.map(n => [n.id, n]))
  const get = (id: string, seen = new Set<string>()): number => {
    if (lv[id] != null) return lv[id]
    if (seen.has(id)) return 0
    seen.add(id)
    const n = byId[id]
    const deps = (n?.depends_on ?? []).filter(d => byId[d])
    return (lv[id] = deps.length ? Math.max(...deps.map(d => get(d, seen))) + 1 : 0)
  }
  a.graph.nodes.forEach(n => get(n.id))
  return lv
}

function build(attempts: AttemptState[]) {
  const nodes: Node[] = []; const edges: Edge[] = []
  let y0 = 0
  let prevOut: string | null = null
  attempts.forEach((a, ai) => {
    const lv = levels(a)
    const maxLv = Math.max(0, ...Object.values(lv))
    const perLevel: Record<number, number> = {}
    const idx: Record<string, number> = {}
    a.graph.nodes.forEach(n => { idx[n.id] = perLevel[lv[n.id]] = (perLevel[lv[n.id]] ?? -1) + 1 })
    const rows = Math.max(1, ...Object.values(perLevel).map(c => c + 1))
    const laneH = rows * ROWH
    const centerY = y0 + LANE_PAD + (laneH - ROWH) / 2 + 24
    const inId = `a${a.attempt}:in`, outId = `a${a.attempt}:out`
    nodes.push({ id: `a${a.attempt}:lane`, type: 'lane', position: { x: 0, y: y0 }, data: { title: a.attempt > 1 ? `Attempt ${a.attempt} · escalated${a.escalatedReason ? ': ' + a.escalatedReason : ''}` : 'Attempt 1', pathway: a.graph.pathway, escalated: a.attempt > 1 }, draggable: false, selectable: false, width: 560, height: 20 })
    const nodeEntries = Object.values(a.nodes)
    const running = nodeEntries.some(n => n.status === 'running')
    const allDone = nodeEntries.length > 0 && nodeEntries.every(n => n.status === 'done' || n.status === 'failed')
    nodes.push({ id: inId, type: 'io', position: { x: 0, y: centerY + 20 }, data: { kind: 'in', label: a.attempt > 1 ? 'Re-plan' : 'Query', state: 'active' } })
    a.graph.nodes.forEach(n => {
      const st = a.nodes[n.id]
      nodes.push({
        id: `a${a.attempt}:${n.id}`, type: 'gnode',
        position: { x: 110 + (lv[n.id] + 0) * COLW, y: y0 + LANE_PAD + 24 + idx[n.id] * ROWH + (laneH - (perLevel[lv[n.id]] + 1) * ROWH) / 2 },
        data: {
          kind: n.kind, label: n.label, component: n.component, status: st?.status ?? 'pending',
          latency: st?.result?.latency_ms, tokens: st?.result ? st.result.tokens_in + st.result.tokens_out : undefined,
          model: st?.result?.model, error: st?.result?.error,
        } satisfies GNodeData,
      })
      const deps = n.depends_on.filter(d => a.nodes[d])
      const srcs = deps.length ? deps.map(d => `a${a.attempt}:${d}`) : [inId]
      srcs.forEach(s => edges.push({
        id: `${s}->${n.id}`, source: s, target: `a${a.attempt}:${n.id}`,
        animated: st?.status === 'running', markerEnd: { type: MarkerType.ArrowClosed, color: '#4a5060', width: 14, height: 14 },
        style: { stroke: st?.status === 'pending' ? '#2a2e38' : '#4a5060', strokeWidth: 1.4 },
      }))
    })
    const conf = a.confidence
    nodes.push({
      id: outId, type: 'io',
      position: { x: 110 + (maxLv + 1) * COLW, y: centerY + 20 },
      data: { kind: 'out', label: conf ? `Answer · ${(conf.score * 100).toFixed(0)}%` : allDone ? 'Checking…' : 'Candidate', state: conf ? (conf.passed ? 'pass' : 'fail') : running ? 'idle' : 'idle' },
    })
    edges.push({
      id: `${a.graph.answer_node}->${outId}`, source: `a${a.attempt}:${a.graph.answer_node}`, target: outId,
      markerEnd: { type: MarkerType.ArrowClosed, color: '#4a5060', width: 14, height: 14 }, style: { stroke: '#4a5060', strokeWidth: 1.4 },
    })
    if (prevOut) edges.push({
      id: `esc:${prevOut}->${inId}`, source: prevOut, target: inId, type: 'smoothstep', animated: true,
      label: 'escalate', labelStyle: { fill: '#fcd34d', fontSize: 10 }, labelBgStyle: { fill: '#111318' },
      markerEnd: { type: MarkerType.ArrowClosed, color: '#fbbf24', width: 14, height: 14 },
      style: { stroke: '#fbbf24', strokeWidth: 1.4, strokeDasharray: '5 4' },
      sourceHandle: undefined,
    })
    prevOut = outId
    y0 += LANE_PAD + 24 + laneH + 30
    void ai
  })
  return { nodes, edges }
}

function Inner({ attempts }: { attempts: AttemptState[] }) {
  const { nodes, edges } = useMemo(() => build(attempts), [attempts])
  const { fitView } = useReactFlow()
  const count = nodes.length
  useEffect(() => {
    const t = setTimeout(() => fitView({ padding: 0.15, duration: 400, maxZoom: 1.1 }), 60)
    return () => clearTimeout(t)
  }, [count, fitView])
  return (
    <ReactFlow
      nodes={nodes} edges={edges} nodeTypes={nodeTypes} fitView
      nodesConnectable={false} elementsSelectable={false} minZoom={0.3} maxZoom={1.5}
      defaultEdgeOptions={{ type: 'default' }} colorMode="dark"
    >
      <Background variant={BackgroundVariant.Dots} gap={22} size={1} color="#1d2029" />
      <Controls showInteractive={false} position="bottom-right" />
    </ReactFlow>
  )
}

export function PathwayGraph({ attempts, running }: { attempts: AttemptState[]; running?: boolean }) {
  const height = Math.min(640, 300 + Math.max(0, attempts.length - 1) * 120)
  if (!attempts.length) {
    return (
      <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-line text-center text-xs text-ink-mute" style={{ height: 260 }}>
        {running ? <><Loader2 className="animate-spin text-accent" size={18} />Estimating complexity and designing a pathway…</> : 'The execution graph designed for your input appears here.'}
      </div>
    )
  }
  return (
    <div className="overflow-hidden rounded-lg border border-line bg-[#0c0e12]" style={{ height }}>
      <ReactFlowProvider><Inner attempts={attempts} /></ReactFlowProvider>
    </div>
  )
}

export function GraphLegend() {
  return (
    <div className="flex flex-wrap gap-x-3 gap-y-1">
      {(Object.keys(KIND) as NodeKind[]).map(k => {
        const I = KIND[k].icon
        return <span key={k} className="flex items-center gap-1 text-[10px] text-ink-mute"><I size={11} style={{ color: KIND[k].color }} />{KIND[k].label}</span>
      })}
    </div>
  )
}
