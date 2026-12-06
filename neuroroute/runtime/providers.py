"""Thin async adapters over LLM providers, plus tier resolution.

Every provider returns the same `LLMResponse`, so the rest of the system never
cares where a model runs.
"""
from __future__ import annotations

import asyncio
import os
import time
from dataclasses import dataclass
from typing import Optional

import httpx

from ..config import (ALLOWED_PROVIDERS, CATALOG, OLLAMA_URL, PROVIDER_ENV,
                     STT_CATALOG, ModelSpec)

OPENAI_COMPAT_BASE = {
    "groq": "https://api.groq.com/openai/v1",
    "gemini": "https://generativelanguage.googleapis.com/v1beta/openai",
    "openrouter": "https://openrouter.ai/api/v1",
}


@dataclass
class LLMResponse:
    text: str
    tokens_in: int
    tokens_out: int
    latency_ms: float
    model: str
    provider: str
    cost_usd: float


class ProviderError(RuntimeError):
    pass


class QuotaExhausted(ProviderError):
    """The provider's daily quota for this model is used up; the tier fails over to its next candidate."""


_exhausted: set[str] = set()


def mark_exhausted(spec) -> None:
    _exhausted.add(spec.key)
    _resolved.clear()


def _cost(spec: ModelSpec, tin: int, tout: int) -> float:
    return (tin * spec.price_in + tout * spec.price_out) / 1_000_000


def _approx_tokens(text: str) -> int:
    return max(1, len(text) // 4)


_client: Optional[httpx.AsyncClient] = None


def client() -> httpx.AsyncClient:
    global _client
    if _client is None:
        _client = httpx.AsyncClient(timeout=httpx.Timeout(120.0, connect=5.0))
    return _client


# Ollama on CPU can only serve one generation efficiently at a time.
_ollama_lock = asyncio.Semaphore(int(os.getenv("OLLAMA_CONCURRENCY", "1")))


# ---------------------------------------------------------------- rate limiting
# Groq free tier: ~8K tokens/minute per model (6K for allam). Pace requests client-side so
# bursts don't exhaust retries; waiting here is queueing and is excluded from latency.
TPM_LIMITS = {"allam-2-7b": 5500}
DEFAULT_TPM = {"groq": 7200}


class _TokenWindow:
    def __init__(self, limit: int) -> None:
        self.limit = limit
        self.events: list[tuple[float, int]] = []
        self.lock = asyncio.Lock()

    async def acquire(self, tokens: int) -> float:
        waited = 0.0
        tokens = min(tokens, self.limit)
        while True:
            async with self.lock:
                now = time.monotonic()
                self.events = [(t, n) for t, n in self.events if now - t < 60]
                used = sum(n for _, n in self.events)
                if used + tokens <= self.limit:
                    self.events.append((now, tokens))
                    return waited
                wait = 60 - (now - self.events[0][0]) + 0.05
            await asyncio.sleep(wait)
            waited += wait


_windows: dict[str, _TokenWindow] = {}


def _window(spec: ModelSpec) -> Optional[_TokenWindow]:
    lim = TPM_LIMITS.get(spec.model, DEFAULT_TPM.get(spec.provider))
    if not lim:
        return None
    if spec.model not in _windows:
        _windows[spec.model] = _TokenWindow(lim)
    return _windows[spec.model]


async def chat(spec: ModelSpec, messages: list[dict], *, max_tokens: int = 512,
               temperature: float = 0.2, image_b64: Optional[str] = None,
               json_mode: bool = False) -> LLMResponse:
    """Run one chat completion on `spec`. `messages` are OpenAI-style dicts."""
    t0 = time.perf_counter()
    waited = 0.0
    if spec.provider == "ollama":
        text, tin, tout = await _ollama(spec, messages, max_tokens, temperature, image_b64, json_mode)
    elif spec.provider in OPENAI_COMPAT_BASE:
        text, tin, tout, waited = await _openai_compat(spec, messages, max_tokens, temperature, image_b64, json_mode)
    elif spec.provider == "anthropic":
        text, tin, tout = await _anthropic(spec, messages, max_tokens, temperature, image_b64)
    else:
        raise ProviderError(f"unknown provider {spec.provider}")
    # Rate-limit back-off is queueing, not model latency: exclude it so comparisons stay fair.
    latency = (time.perf_counter() - t0 - waited) * 1000
    return LLMResponse(text=text.strip(), tokens_in=tin, tokens_out=tout, latency_ms=latency,
                       model=spec.model, provider=spec.provider, cost_usd=_cost(spec, tin, tout))


async def _ollama(spec, messages, max_tokens, temperature, image_b64, json_mode):
    msgs = [dict(m) for m in messages]
    if image_b64:
        msgs[-1]["images"] = [image_b64]
    body = {"model": spec.model, "messages": msgs, "stream": False,
            "options": {"num_predict": max_tokens, "temperature": temperature}}
    if json_mode:
        body["format"] = "json"
    async with _ollama_lock:
        r = await client().post(f"{OLLAMA_URL}/api/chat", json=body)
    if r.status_code != 200:
        raise ProviderError(f"ollama {r.status_code}: {r.text[:200]}")
    j = r.json()
    text = j.get("message", {}).get("content", "")
    return text, j.get("prompt_eval_count") or _approx_tokens(str(messages)), j.get("eval_count") or _approx_tokens(text)


async def _openai_compat(spec, messages, max_tokens, temperature, image_b64, json_mode):
    key = os.getenv(PROVIDER_ENV[spec.provider], "")
    msgs = [dict(m) for m in messages]
    if image_b64:
        last = msgs[-1]
        mime = "image/png" if image_b64.startswith("iVBOR") else "image/jpeg"
        last["content"] = [
            {"type": "text", "text": last["content"]},
            {"type": "image_url", "image_url": {"url": f"data:{mime};base64,{image_b64}"}},
        ]
    body = {"model": spec.model, "messages": msgs, "max_tokens": max_tokens, "temperature": temperature}
    if json_mode:
        body["response_format"] = {"type": "json_object"}
    body.update(spec.extra)
    waited = 0.0
    win = _window(spec)
    if win is not None:   # Groq reserves prompt + the full max_tokens against tokens/minute up front
        waited += await win.acquire(sum(len(str(m.get("content", ""))) for m in messages) // 4
                                    + max_tokens + 50)
    for attempt in range(10):
        r = await client().post(f"{OPENAI_COMPAT_BASE[spec.provider]}/chat/completions",
                                json=body, headers={"Authorization": f"Bearer {key}"})
        if r.status_code == 429 and "per day" in r.text:   # daily quota gone: fail over to the next model
            mark_exhausted(spec)
            raise QuotaExhausted(f"{spec.provider}:{spec.model} daily quota exhausted")
        if r.status_code in (429, 503) and attempt < 9:  # free-tier rate limits (tokens/minute)
            try:
                wait = float(r.headers.get("retry-after", 0)) or min(2 ** attempt, 20)
            except ValueError:
                wait = min(2 ** attempt, 20)
            w = min(wait, 30) + 0.25 * attempt
            t_w = time.perf_counter()
            await asyncio.sleep(w)
            waited += time.perf_counter() - t_w + 0.0
            continue
        break
    if r.status_code != 200:
        raise ProviderError(f"{spec.provider} {r.status_code}: {r.text[:300]}")
    j = r.json()
    text = j["choices"][0]["message"].get("content") or ""
    u = j.get("usage") or {}
    return (text, u.get("prompt_tokens") or _approx_tokens(str(messages)),
            u.get("completion_tokens") or _approx_tokens(text), waited)


async def _anthropic(spec, messages, max_tokens, temperature, image_b64):
    key = os.getenv("ANTHROPIC_API_KEY", "")
    system = "\n".join(m["content"] for m in messages if m["role"] == "system")
    conv = [{"role": m["role"], "content": m["content"]} for m in messages if m["role"] != "system"]
    if image_b64:
        mime = "image/png" if image_b64.startswith("iVBOR") else "image/jpeg"
        conv[-1]["content"] = [
            {"type": "image", "source": {"type": "base64", "media_type": mime, "data": image_b64}},
            {"type": "text", "text": conv[-1]["content"]},
        ]
    body = {"model": spec.model, "max_tokens": max_tokens, "temperature": temperature, "messages": conv}
    if system:
        body["system"] = system
    r = await client().post("https://api.anthropic.com/v1/messages", json=body,
                            headers={"x-api-key": key, "anthropic-version": "2023-06-01"})
    if r.status_code != 200:
        raise ProviderError(f"anthropic {r.status_code}: {r.text[:300]}")
    j = r.json()
    text = "".join(b.get("text", "") for b in j.get("content", []) if b.get("type") == "text")
    u = j.get("usage", {})
    return text, u.get("input_tokens", 0), u.get("output_tokens", 0)


async def transcribe(audio_b64: str) -> LLMResponse:
    """Speech-to-text via Groq Whisper (OpenAI-compatible)."""
    import base64
    spec = next((s for s in STT_CATALOG if provider_available(s)), None)
    if spec is None:
        raise ProviderError("no speech-to-text provider configured (set GROQ_API_KEY)")
    t0 = time.perf_counter()
    audio = base64.b64decode(audio_b64)
    r = await client().post(f"{OPENAI_COMPAT_BASE[spec.provider]}/audio/transcriptions",
                            headers={"Authorization": f"Bearer {os.getenv(PROVIDER_ENV[spec.provider])}"},
                            data={"model": spec.model}, files={"file": ("audio.wav", audio)})
    if r.status_code != 200:
        raise ProviderError(f"stt {r.status_code}: {r.text[:200]}")
    text = r.json().get("text", "")
    # Whisper on Groq is billed per audio-second; reference ~$0.04/hour -> approximate by bytes.
    secs = len(audio) / 32000
    return LLMResponse(text=text, tokens_in=0, tokens_out=_approx_tokens(text),
                       latency_ms=(time.perf_counter() - t0) * 1000, model=spec.model,
                       provider=spec.provider, cost_usd=secs * 0.04 / 3600)


# ------------------------------------------------------------------ availability
_ollama_models: Optional[set[str]] = None


def _ollama_tags() -> set[str]:
    global _ollama_models
    if _ollama_models is None:
        try:
            r = httpx.get(f"{OLLAMA_URL}/api/tags", timeout=2.0)
            _ollama_models = {m["name"] for m in r.json().get("models", [])}
        except Exception:
            _ollama_models = set()
    return _ollama_models


def provider_available(spec: ModelSpec) -> bool:
    if spec.key in _exhausted:
        return False
    if ALLOWED_PROVIDERS and spec.provider not in ALLOWED_PROVIDERS:
        return False
    if spec.provider == "ollama":
        return spec.model in _ollama_tags()
    return bool(os.getenv(PROVIDER_ENV.get(spec.provider, ""), ""))


_resolved: dict[str, Optional[ModelSpec]] = {}


def resolve(tier: str) -> Optional[ModelSpec]:
    """Return the model bound to `tier`, or None if nothing is available."""
    if tier not in _resolved:
        _resolved[tier] = next((s for s in CATALOG.get(tier, []) if provider_available(s)), None)
    return _resolved[tier]


def resolved_catalog() -> dict[str, Optional[dict]]:
    out = {}
    for tier in CATALOG:
        s = resolve(tier)
        out[tier] = None if s is None else {"provider": s.provider, "model": s.model,
                                            "price_in": s.price_in, "price_out": s.price_out,
                                            "free": s.free, "params_b": s.params_b}
    stt = next((s for s in STT_CATALOG if provider_available(s)), None)
    out["stt"] = None if stt is None else {"provider": stt.provider, "model": stt.model}
    return out


def reset_resolution() -> None:
    global _ollama_models
    _ollama_models = None
    _resolved.clear()
