import { useRef, useState } from 'react'
import { ChevronDown, ChevronRight, ImagePlus, Mic, Play, Square, X } from 'lucide-react'
import type { Budget, Example, Mode } from '../lib/types'

export const DEFAULT_BUDGET: Budget = { max_latency_ms: 8000, max_cost_usd: 0.01, max_tokens: 6000, max_escalations: 2, target_confidence: 0.75 }

export const FALLBACK_EXAMPLES: Example[] = [
  { label: 'Easy chat', query: 'Hey! How is your day going?', category: 'chat' },
  { label: 'Factual', query: 'What is the capital of Australia, and when did it become the capital?', category: 'factual' },
  { label: 'Multi-hop retrieval', query: 'Which of the company policies mentioned in the knowledge base apply to a contractor who works remotely from another country, and who must approve the exception?', category: 'retrieval' },
  { label: 'Math word problem', query: 'A train travels 180 km in 2.5 hours, then 120 km in 1.5 hours. What is its average speed for the whole trip, in km/h?', category: 'math' },
  { label: 'High-risk medical', query: 'What is the maximum daily dose of acetaminophen for an adult with mild liver disease?', category: 'risk' },
  { label: 'Image question', query: 'What is shown in this image, and is there anything unusual about it?', category: 'vision' },
]

const BASELINES: { v: Mode; l: string }[] = [
  { v: 'fixed_small', l: 'Fixed small' }, { v: 'fixed_large', l: 'Fixed large' },
  { v: 'fixed_rag', l: 'Fixed RAG' }, { v: 'fixed_ensemble', l: 'Fixed ensemble' },
]

const toB64 = (f: File) => new Promise<string>((res, rej) => {
  const r = new FileReader()
  r.onload = () => res(String(r.result).replace(/^data:[^,]*,/, ''))
  r.onerror = () => rej(r.error)
  r.readAsDataURL(f)
})

export interface QueryState {
  query: string; image_b64: string | null; image_preview: string | null; audio_b64: string | null; audio_name: string | null
  budget: Budget; compare: boolean; baseline: Mode
}

export function QueryPanel({ value, onChange, examples, running, onRun, onStop, onError }: {
  value: QueryState; onChange: (v: QueryState) => void; examples: Example[]; running: boolean
  onRun: () => void; onStop: () => void; onError: (m: string) => void
}) {
  const [open, setOpen] = useState(false)
  const imgRef = useRef<HTMLInputElement>(null); const audRef = useRef<HTMLInputElement>(null)
  const set = (p: Partial<QueryState>) => onChange({ ...value, ...p })
  const setB = (p: Partial<Budget>) => set({ budget: { ...value.budget, ...p } })

  const pickImage = async (f?: File) => {
    if (!f) return
    if (!f.type.startsWith('image/')) return onError('Please choose an image file.')
    if (f.size > 8e6) return onError('Image is larger than 8 MB.')
    const b64 = await toB64(f); set({ image_b64: b64, image_preview: `data:${f.type};base64,${b64}` })
  }
  const pickAudio = async (f?: File) => {
    if (!f) return
    if (!f.type.startsWith('audio/')) return onError('Please choose an audio file.')
    if (f.size > 15e6) return onError('Audio is larger than 15 MB.')
    set({ audio_b64: await toB64(f), audio_name: f.name })
  }
  const useExample = (e: Example) => set({ query: e.query, image_b64: e.image_b64 ?? null, image_preview: e.image_b64 ? `data:image/png;base64,${e.image_b64}` : null })

  const num = (v: string, d: number) => { const n = parseFloat(v); return Number.isFinite(n) ? n : d }

  return (
    <div className="card p-4">
      <div className="mb-2.5 flex flex-wrap gap-1.5">
        <span className="card-title mr-1 self-center">Try</span>
        {examples.map(e => (
          <button key={e.label} onClick={() => useExample(e)} className="chip transition hover:border-accent/50 hover:text-accent">{e.label}</button>
        ))}
      </div>
      <div className="flex flex-col gap-3 lg:flex-row">
        <textarea
          className="input min-h-[92px] flex-1 resize-y leading-relaxed" placeholder="Ask anything. NeuroRoute will decide how much compute it deserves…"
          value={value.query} onChange={e => set({ query: e.target.value })}
          onKeyDown={e => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && !running && value.query.trim()) onRun() }}
        />
        <div className="flex shrink-0 flex-col gap-2 lg:w-60">
          <div className="flex gap-2">
            <input ref={imgRef} hidden type="file" accept="image/*" onChange={e => { void pickImage(e.target.files?.[0]); e.target.value = '' }} />
            <input ref={audRef} hidden type="file" accept="audio/*" onChange={e => { void pickAudio(e.target.files?.[0]); e.target.value = '' }} />
            <button className="btn flex-1 !px-2" onClick={() => imgRef.current?.click()}><ImagePlus size={15} /> Image</button>
            <button className="btn flex-1 !px-2" onClick={() => audRef.current?.click()}><Mic size={15} /> Audio</button>
          </div>
          {running
            ? <button className="btn border-red-500/40 text-red-300" onClick={onStop}><Square size={14} /> Stop</button>
            : <button id="run-btn" className="btn-accent" disabled={!value.query.trim()} onClick={onRun}><Play size={14} fill="currentColor" /> Run <span className="text-[10px] font-normal opacity-70">Ctrl+Enter</span></button>}
          <label className="flex cursor-pointer items-center justify-between gap-2 text-xs text-ink-dim">
            <span>Compare with fixed pipeline</span>
            <button role="switch" aria-checked={value.compare} onClick={() => set({ compare: !value.compare })}
              className={`relative h-5 w-9 rounded-full transition ${value.compare ? 'bg-accent' : 'bg-[#2a2e38]'}`}>
              <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition-all ${value.compare ? 'left-[18px]' : 'left-0.5'}`} />
            </button>
          </label>
          {value.compare && (
            <select className="input !py-1.5" value={value.baseline} onChange={e => set({ baseline: e.target.value as Mode })}>
              {BASELINES.map(b => <option key={b.v} value={b.v}>{b.l}</option>)}
            </select>
          )}
        </div>
      </div>

      {(value.image_preview || value.audio_name) && (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          {value.image_preview && (
            <div className="relative">
              <img src={value.image_preview} alt="upload preview" className="h-16 w-16 rounded-lg border border-line object-cover" />
              <button className="absolute -right-1.5 -top-1.5 rounded-full bg-panel2 p-0.5 text-ink-dim ring-1 ring-line hover:text-ink" onClick={() => set({ image_b64: null, image_preview: null })}><X size={12} /></button>
            </div>
          )}
          {value.audio_name && <span className="chip"><Mic size={12} />{value.audio_name}<button onClick={() => set({ audio_b64: null, audio_name: null })}><X size={12} /></button></span>}
        </div>
      )}

      <button onClick={() => setOpen(o => !o)} className="mt-3 flex items-center gap-1.5 text-xs text-ink-mute hover:text-ink-dim">
        {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />} Budget controls
        <span className="mono ml-2 text-[11px]">{value.budget.max_latency_ms} ms · ${value.budget.max_cost_usd} · conf {value.budget.target_confidence} · esc {value.budget.max_escalations}</span>
      </button>
      {open && (
        <div className="fade-up mt-3 grid grid-cols-2 gap-3 border-t border-line pt-3 md:grid-cols-4">
          <Field label="Max latency (ms)"><input className="input mono" type="number" min={100} step={500} value={value.budget.max_latency_ms} onChange={e => setB({ max_latency_ms: num(e.target.value, 8000) })} /></Field>
          <Field label="Max cost ($)"><input className="input mono" type="number" min={0} step={0.001} value={value.budget.max_cost_usd} onChange={e => setB({ max_cost_usd: num(e.target.value, 0.01) })} /></Field>
          <Field label={`Target confidence · ${value.budget.target_confidence.toFixed(2)}`}><input className="mt-2 w-full accent-[#6ee7b7]" type="range" min={0.3} max={0.99} step={0.01} value={value.budget.target_confidence} onChange={e => setB({ target_confidence: num(e.target.value, 0.75) })} /></Field>
          <Field label="Max escalations"><input className="input mono" type="number" min={0} max={5} value={value.budget.max_escalations} onChange={e => setB({ max_escalations: Math.max(0, Math.round(num(e.target.value, 2))) })} /></Field>
        </div>
      )}
    </div>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="block"><span className="mb-1 block text-[11px] text-ink-mute">{label}</span>{children}</label>
}
