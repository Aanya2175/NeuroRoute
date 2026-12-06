import { createContext, useCallback, useContext, useState, type ReactNode } from 'react'
import { AlertTriangle, CheckCircle2, X } from 'lucide-react'

type Kind = 'error' | 'success' | 'info'
interface T { id: number; kind: Kind; text: string }
const Ctx = createContext<(text: string, kind?: Kind) => void>(() => {})
export const useToast = () => useContext(Ctx)

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<T[]>([])
  const push = useCallback((text: string, kind: Kind = 'error') => {
    const id = Date.now() + Math.random()
    setItems(x => [...x.slice(-3), { id, kind, text }])
    setTimeout(() => setItems(x => x.filter(i => i.id !== id)), 6000)
  }, [])
  return (
    <Ctx.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed bottom-4 right-4 z-50 flex w-[340px] flex-col gap-2">
        {items.map(t => (
          <div key={t.id} className="toast-in pointer-events-auto flex items-start gap-2.5 rounded-lg border border-line bg-panel2 p-3 text-sm shadow-xl shadow-black/40">
            {t.kind === 'success' ? <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-accent" /> : <AlertTriangle size={16} className={`mt-0.5 shrink-0 ${t.kind === 'error' ? 'text-red-400' : 'text-amber-300'}`} />}
            <div className="flex-1 break-words text-ink-dim">{t.text}</div>
            <button onClick={() => setItems(x => x.filter(i => i.id !== t.id))} className="text-ink-mute hover:text-ink"><X size={14} /></button>
          </div>
        ))}
      </div>
    </Ctx.Provider>
  )
}
