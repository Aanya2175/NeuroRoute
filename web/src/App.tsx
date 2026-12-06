import { useEffect, useState } from 'react'
import { BarChart3, Brain, Cpu, FlaskConical, Zap } from 'lucide-react'
import Playground from './pages/Playground'
import Benchmark from './pages/Benchmark'
import RouterBrain from './pages/RouterBrain'
import System from './pages/System'
import { isMock } from './lib/mockData'
import { api } from './lib/api'

const TABS = [
  { id: 'playground', label: 'Playground', icon: Zap },
  { id: 'benchmark', label: 'Benchmark', icon: BarChart3 },
  { id: 'brain', label: 'Router brain', icon: Brain },
  { id: 'system', label: 'System', icon: Cpu },
] as const
type Tab = typeof TABS[number]['id']

export default function App() {
  const initial = (window.location.hash.slice(1) as Tab)
  const [tab, setTab] = useState<Tab>(TABS.some(t => t.id === initial) ? initial : 'playground')
  const [online, setOnline] = useState<boolean | null>(null)
  useEffect(() => { window.location.hash = tab }, [tab])
  useEffect(() => {
    if (isMock()) { setOnline(true); return }
    const ping = () => api.health().then(() => setOnline(true)).catch(() => setOnline(false))
    void ping(); const t = setInterval(ping, 10000); return () => clearInterval(t)
  }, [])

  return (
    <div className="min-h-full">
      <header className="sticky top-0 z-40 border-b border-line bg-bg/80 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1500px] items-center gap-6 px-6 py-3">
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent-soft ring-1 ring-accent/30">
              <svg width="18" height="18" viewBox="0 0 32 32"><path d="M6 23 L13 10 L18 19 L26 7" stroke="#6ee7b7" strokeWidth="3" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>
            </div>
            <div className="leading-tight">
              <div className="text-[15px] font-semibold tracking-tight">Neuro<span className="text-accent">Route</span></div>
              <div className="hidden text-[11px] text-ink-mute lg:block">Self-optimizing inference: every input gets its own compute path</div>
            </div>
          </div>
          <nav className="ml-4 flex gap-1">
            {TABS.map(t => (
              <button key={t.id} onClick={() => setTab(t.id)}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm transition ${tab === t.id ? 'bg-panel2 text-ink ring-1 ring-line' : 'text-ink-mute hover:text-ink-dim'}`}>
                <t.icon size={14} className={tab === t.id ? 'text-accent' : ''} />{t.label}
              </button>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-3 text-[11px]">
            {isMock() && <span className="flex items-center gap-1 rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-amber-300"><FlaskConical size={11} /> mock mode</span>}
            <span className="mono flex items-center gap-1.5 text-ink-mute">
              <span className={`h-1.5 w-1.5 rounded-full ${online === null ? 'bg-ink-mute' : online ? 'bg-accent' : 'bg-red-400'}`} />
              {online === null ? 'connecting' : online ? 'backend online' : 'backend offline'}
            </span>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-[1500px] px-6 py-6">
        {tab === 'playground' && <Playground />}
        {tab === 'benchmark' && <Benchmark />}
        {tab === 'brain' && <RouterBrain />}
        {tab === 'system' && <System />}
      </main>
    </div>
  )
}
