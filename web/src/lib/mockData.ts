import type { BenchSummary, Catalog, Policy, Stats } from './types'
import { mockStats } from './mock'

export const isMock = () => typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('mock')
const d = (ms = 250) => new Promise(r => setTimeout(r, ms))

export const mockCatalog = async (): Promise<Catalog> => { await d(); return {
  tiers: {
    small: { provider: 'groq', model: 'llama-3.1-8b-instant', price_in: 0.05, price_out: 0.08, free: true, params_b: 8 },
    medium: { provider: 'groq', model: 'llama-3.3-70b-versatile', price_in: 0.59, price_out: 0.79, free: true, params_b: 70 },
    large: { provider: 'groq', model: 'openai/gpt-oss-120b', price_in: 0.15, price_out: 0.6, free: true, params_b: 120 },
    verifier: { provider: 'groq', model: 'llama-3.1-8b-instant', price_in: 0.05, price_out: 0.08, free: true, params_b: 8 },
    vision: { provider: 'groq', model: 'llama-4-scout-17b', price_in: 0.11, price_out: 0.34, free: true, params_b: 17 },
    stt: null,
  },
  components: {
    'llm.small': { description: 'Small, fast LLM for easy chat and factual questions.', nominal_ms: 450 },
    'llm.medium': { description: 'Mid-size LLM for multi-step answers.', nominal_ms: 1100 },
    'llm.large': { description: 'Frontier-class LLM for hard or high-risk inputs.', nominal_ms: 2200 },
    'retriever.bm25': { description: 'Sparse retriever over the local knowledge base.', nominal_ms: 120 },
    'tool.calculator': { description: 'Safe Python expression evaluator for arithmetic.', nominal_ms: 5 },
    'llm.verifier': { description: 'Checks claims in the draft against retrieved evidence.', nominal_ms: 600 },
    'vision.describe': { description: 'Vision-language model for image questions.', nominal_ms: 1500 },
    'agg.select': { description: 'Aggregates candidate answers and picks the verified one.', nominal_ms: 3 },
  },
} }
export const mockStatsApi = async (): Promise<Stats> => { await d(); const s = mockStats(); s.requests += Math.floor(Math.random() * 3); return s }
export const mockPolicy = async (): Promise<Policy> => { await d(); return { total_updates: 148, arms: [
  { pathway: 'direct_small', pulls: 61, mean_reward: 0.78 }, { pathway: 'tool_small', pulls: 9, mean_reward: 0.83 },
  { pathway: 'direct_medium', pulls: 24, mean_reward: 0.66 }, { pathway: 'rag_medium', pulls: 32, mean_reward: 0.71 },
  { pathway: 'tool_medium', pulls: 5, mean_reward: 0.55 }, { pathway: 'vision_medium', pulls: 4, mean_reward: 0.6 },
  { pathway: 'direct_large', pulls: 3, mean_reward: 0.41 }, { pathway: 'rag_large', pulls: 2, mean_reward: 0.38 },
  { pathway: 'verified_large', pulls: 16, mean_reward: 0.47 }, { pathway: 'ensemble_verified', pulls: 6, mean_reward: 0.31 },
] } }
const st = (acc: number, lat: number, cost: number, esc: number) => ({ n: 120, accuracy: acc, avg_latency_ms: lat, p50_latency_ms: lat * 0.8, p95_latency_ms: lat * 2.1, avg_cost_usd: cost, total_cost_usd: cost * 120, avg_tokens: cost * 1e6 / 3, escalation_rate: esc })
const cats = ['chat', 'factual', 'retrieval', 'math', 'risk', 'vision']
const pc = (base: number[]) => Object.fromEntries(cats.map((c, i) => [c, st(base[i], 1000, 0.001, 0)]))
export const mockBenchmark = async (): Promise<BenchSummary> => { await d(); return { modes: {
  adaptive: { overall: st(0.89, 1180, 0.00041, 0.19), per_category: pc([0.99, 0.93, 0.88, 0.9, 0.86, 0.78]), pathway_counts: { direct_small: 52, rag_medium: 28, verified_large: 14, direct_medium: 16, tool_small: 10 } },
  fixed_small: { overall: st(0.61, 520, 0.00006, 0), per_category: pc([0.97, 0.7, 0.4, 0.5, 0.55, 0.3]) },
  fixed_large: { overall: st(0.9, 2650, 0.0047, 0), per_category: pc([1, 0.95, 0.85, 0.92, 0.9, 0.82]) },
  fixed_rag: { overall: st(0.78, 1500, 0.0012, 0), per_category: pc([0.9, 0.8, 0.9, 0.6, 0.7, 0.4]) },
  fixed_ensemble: { overall: st(0.91, 4900, 0.0098, 0), per_category: pc([1, 0.96, 0.9, 0.93, 0.92, 0.8]) },
} } }
