import { Copy, Sparkles } from 'lucide-react'
import type { RunState } from '../lib/types'
import { Markdown } from './Markdown'
import { Card, Skeleton } from './ui'

export function FinalAnswer({ run, title = 'Final answer' }: { run: RunState; title?: string }) {
  const ans = run.response?.answer
  return (
    <Card title={title} right={ans && <button className="text-ink-mute hover:text-ink" title="Copy" onClick={() => navigator.clipboard?.writeText(ans)}><Copy size={13} /></button>}>
      {ans ? <div className="fade-up"><Markdown text={ans} /></div>
        : run.status === 'running' ? <div className="space-y-2"><Skeleton className="h-3.5 w-11/12" /><Skeleton className="h-3.5 w-9/12" /><Skeleton className="h-3.5 w-10/12" /></div>
        : run.status === 'error' ? <div className="text-sm text-red-300">{run.error ?? 'Request failed.'}</div>
        : <div className="flex items-center gap-2 py-4 text-xs text-ink-mute"><Sparkles size={14} /> The answer appears once confidence passes or the budget is exhausted.</div>}
    </Card>
  )
}
