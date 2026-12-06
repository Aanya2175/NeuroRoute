import type { ReactNode } from 'react'
import { Inbox } from 'lucide-react'

export function Card({ title, right, children, className = '' }: { title?: ReactNode; right?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`card p-4 ${className}`}>
      {(title || right) && (
        <header className="mb-3 flex items-center justify-between gap-2">
          <h3 className="card-title">{title}</h3>
          {right}
        </header>
      )}
      {children}
    </section>
  )
}

export function Bar({ value, label, display, color = 'bg-accent', marker }: { value: number; label?: ReactNode; display?: ReactNode; color?: string; marker?: number }) {
  const w = Math.max(0, Math.min(1, value)) * 100
  return (
    <div>
      {(label || display) && (
        <div className="mb-1 flex items-center justify-between text-xs">
          <span className="text-ink-dim">{label}</span>
          <span className="mono text-ink">{display ?? value.toFixed(2)}</span>
        </div>
      )}
      <div className="relative h-1.5 overflow-hidden rounded-full bg-[#1b1e26]">
        <div className={`h-full rounded-full transition-all duration-700 ease-out ${color}`} style={{ width: `${w}%` }} />
        {marker != null && <div className="absolute top-0 h-full w-px bg-white/70" style={{ left: `${marker * 100}%` }} />}
      </div>
    </div>
  )
}

export function Stat({ label, value, sub, accent }: { label: string; value: ReactNode; sub?: ReactNode; accent?: boolean }) {
  return (
    <div className="min-w-0">
      <div className="card-title">{label}</div>
      <div className={`mono mt-1 truncate text-xl font-semibold ${accent ? 'text-accent' : 'text-ink'}`}>{value}</div>
      {sub && <div className="mono mt-0.5 truncate text-[11px] text-ink-mute">{sub}</div>}
    </div>
  )
}

export function Badge({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'good' | 'warn' | 'bad' | 'accent' }) {
  const tones = {
    neutral: 'border-line bg-panel2 text-ink-dim', good: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
    warn: 'border-amber-500/30 bg-amber-500/10 text-amber-300', bad: 'border-red-500/30 bg-red-500/10 text-red-300',
    accent: 'border-accent/30 bg-accent-soft text-accent',
  }
  return <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md border px-2 py-0.5 text-[11px] font-medium ${tones[tone]}`}>{children}</span>
}

export function Skeleton({ className = '' }: { className?: string }) { return <div className={`skeleton ${className}`} /> }

export function Empty({ title, hint, icon }: { title: string; hint?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-6 py-14 text-center">
      <div className="text-ink-mute">{icon ?? <Inbox size={28} />}</div>
      <div className="text-sm font-medium text-ink-dim">{title}</div>
      {hint && <div className="max-w-md text-xs text-ink-mute">{hint}</div>}
    </div>
  )
}
