import { Bot, Calculator, Database, Eye, GitMerge, Mic, ShieldCheck, type LucideIcon } from 'lucide-react'
import type { NodeKind } from './types'

export const KIND: Record<NodeKind, { icon: LucideIcon; color: string; label: string }> = {
  llm: { icon: Bot, color: '#818cf8', label: 'LLM' },
  retriever: { icon: Database, color: '#38bdf8', label: 'Retriever' },
  tool: { icon: Calculator, color: '#fbbf24', label: 'Tool' },
  vision: { icon: Eye, color: '#f472b6', label: 'Vision' },
  audio: { icon: Mic, color: '#fb923c', label: 'Audio' },
  verifier: { icon: ShieldCheck, color: '#2dd4bf', label: 'Verifier' },
  aggregator: { icon: GitMerge, color: '#a1a1aa', label: 'Aggregator' },
}
