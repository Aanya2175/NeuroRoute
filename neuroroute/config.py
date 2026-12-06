"""Model catalog and runtime configuration.

Each *tier* lists candidate models in preference order. At start-up the first
candidate whose provider is available (API key present / Ollama reachable) is
bound to the tier. This keeps NeuroRoute provider-agnostic: the same router
runs fully local (Ollama, CPU) or on hosted free-tier APIs.

Prices are USD per 1M tokens (input, output). For free-tier or local models we
record the *reference list price* of the same model on a paid hosted endpoint
so cost comparisons stay meaningful; `free=True` marks that nothing was billed.
"""
from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent.parent
load_dotenv(ROOT / ".env")

DATA_DIR = ROOT / "data"
INDEX_DIR = DATA_DIR / "index"
EVAL_DIR = ROOT / "eval"
POLICY_PATH = DATA_DIR / "router_policy.json"
ESTIMATOR_PATH = DATA_DIR / "estimator.joblib"


@dataclass(frozen=True)
class ModelSpec:
    provider: str            # "ollama" | "groq" | "gemini" | "openrouter" | "anthropic"
    model: str
    price_in: float          # USD / 1M input tokens (reference)
    price_out: float         # USD / 1M output tokens (reference)
    free: bool = True
    vision: bool = False
    params_b: float = 0.0    # parameter count (billions) when known, for docs/UI
    extra: dict = field(default_factory=dict, hash=False, compare=False)

    @property
    def key(self) -> str:
        return f"{self.provider}:{self.model}"


# Preference order per tier. First available wins.
# `extra` = provider-specific request params (e.g. reasoning effort for gpt-oss / qwen3).
CATALOG: dict[str, list[ModelSpec]] = {
    "small": [
        ModelSpec("groq", "allam-2-7b", 0.05, 0.08, params_b=7),
        ModelSpec("ollama", "llama3.2:3b", 0.02, 0.02, params_b=3.2),
    ],
    "medium": [
        ModelSpec("groq", "openai/gpt-oss-20b", 0.075, 0.30, params_b=21, extra={"reasoning_effort": "low"}),
        ModelSpec("ollama", "qwen2.5:1.5b", 0.03, 0.03, params_b=1.5),
    ],
    "large": [
        ModelSpec("groq", "openai/gpt-oss-120b", 0.15, 0.60, params_b=117, extra={"reasoning_effort": "medium"}),
        ModelSpec("anthropic", "claude-sonnet-5-5", 3.00, 15.00, free=False),
        # free fallbacks if the primary's daily quota runs out
        ModelSpec("groq", "qwen/qwen3.8-27b", 0.29, 0.59, params_b=27, extra={"reasoning_effort": "none"}),
        ModelSpec("openrouter", "nvidia/nemotron-3-ultra-550b-a55b:free", 0.30, 1.20, params_b=550),
        ModelSpec("ollama", "llama3.2:3b", 0.06, 0.06, params_b=3.2),
    ],
    # Verifier is deliberately a *different model family* from the answering models.
    "verifier": [
        ModelSpec("groq", "qwen/qwen3.8-27b", 0.29, 0.59, params_b=27, extra={"reasoning_effort": "none"}),
        ModelSpec("gemini", "gemini-2.5-flash", 0.30, 2.50),
        ModelSpec("ollama", "qwen2.5:1.5b", 0.03, 0.03, params_b=1.5),
    ],
    "vision": [
        ModelSpec("openrouter", "google/gemma-4-31b-it:free", 0.10, 0.30, vision=True, params_b=31),
        ModelSpec("openrouter", "nvidia/nemotron-3.5-super-vl:free", 0.10, 0.40, vision=True),
        ModelSpec("gemini", "gemini-2.5-flash", 0.30, 2.50, vision=True),
    ],
}

# Audio transcription (speech-to-text)
STT_CATALOG: list[ModelSpec] = [
    ModelSpec("groq", "whisper-large-v3-turbo", 0.0, 0.0, params_b=0.8),
]

EMBED_MODEL = os.getenv("NEUROROUTE_EMBED_MODEL", "BAAI/bge-small-en-v1.5")  # 384-d, via fastembed (ONNX, CPU)

OLLAMA_URL = os.getenv("OLLAMA_URL", "http://localhost:11434")
PROVIDER_ENV = {
    "groq": "GROQ_API_KEY",
    "gemini": "GEMINI_API_KEY",
    "openrouter": "OPENROUTER_API_KEY",
    "anthropic": "ANTHROPIC_API_KEY",
}
# Restrict providers, e.g. NEUROROUTE_PROVIDERS=ollama for a fully-local run.
ALLOWED_PROVIDERS = {p.strip() for p in os.getenv("NEUROROUTE_PROVIDERS", "").split(",") if p.strip()}


@dataclass
class EngineConfig:
    confidence_threshold: float = 0.75
    self_consistency_samples: int = 2
    retrieval_top_k: int = 4
    # Reward weights for the self-optimizing router: r = quality - a*cost_norm - b*latency_norm
    reward_cost_weight: float = 0.4
    reward_latency_weight: float = 0.25
    cost_norm_usd: float = 0.002
    latency_norm_ms: float = 4000.0
    exploration: float = 0.3      # LinUCB alpha
    learn_online: bool = True
    extra: dict = field(default_factory=dict)


ENGINE = EngineConfig()
