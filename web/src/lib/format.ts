export const fmtMs = (ms?: number | null) => ms == null ? '–' : ms >= 1000 ? `${(ms / 1000).toFixed(2)} s` : `${Math.round(ms)} ms`
export const fmtCost = (c?: number | null) => c == null ? '–' : `$${c.toFixed(6)}`
export const fmtPct = (v?: number | null, d = 1) => v == null ? '–' : `${(v * 100).toFixed(d)}%`
export const fmtNum = (v?: number | null, d = 0) => v == null ? '–' : v.toLocaleString(undefined, { maximumFractionDigits: d })
export const pct01 = (v: number) => Math.max(0, Math.min(100, v * 100))
export const MODE_LABEL: Record<string, string> = {
  adaptive: 'NeuroRoute (adaptive)', adaptive_eco: 'NeuroRoute (eco)', fixed_small: 'Fixed · small', fixed_large: 'Fixed · large',
  fixed_rag: 'Fixed · RAG', fixed_ensemble: 'Fixed · ensemble',
}
export const modeLabel = (m: string) => MODE_LABEL[m] ?? m
