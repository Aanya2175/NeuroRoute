import { useState } from 'react'
import { ChevronDown, ChevronRight, ScrollText } from 'lucide-react'
import type { LogEntry } from '../lib/types'

const color: Record<string, string> = {
  estimate: 'text-sky-300', plan: 'text-indigo-300', node_start: 'text-ink-mute', node_end: 'text-ink-dim',
  confidence: 'text-accent', escalate: 'text-amber-300', final: 'text-accent', error: 'text-red-400',
}

export function EventLog({ log }: { log: LogEntry[] }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="card">
      <button onClick={() => setOpen(o => !o)} className="flex w-full items-center gap-2 px-4 py-3 text-left">
        {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        <ScrollText size={14} className="text-ink-mute" />
        <span className="card-title">Event timeline</span>
        <span className="mono ml-auto text-[11px] text-ink-mute">{log.length} events</span>
      </button>
      {open && (
        <div className="max-h-64 overflow-y-auto border-t border-line px-4 py-2 font-mono text-[11px]">
          {log.length === 0 && <div className="py-3 text-ink-mute">No events yet.</div>}
          {log.map((l, i) => (
            <div key={i} className="flex gap-3 py-0.5">
              <span className="w-16 shrink-0 text-right text-ink-mute">+{(l.t / 1000).toFixed(2)}s</span>
              <span className={`w-20 shrink-0 ${color[l.type]}`}>{l.type}</span>
              <span className="min-w-0 break-words text-ink-dim">{l.text}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
