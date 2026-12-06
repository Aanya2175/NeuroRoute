"""Vision and audio components."""
from __future__ import annotations

from ..runtime.providers import chat, resolve, transcribe
from ..types import NodeResult, NodeSpec
from .base import ExecContext, register


def _res(node: NodeSpec, **kw) -> NodeResult:
    return NodeResult(node_id=node.id, component=node.component, kind=node.kind, **kw)


@register("vision.describe", description="Describe an image in relation to the user's question",
          nominal_ms=3000)
async def vision_describe(node: NodeSpec, ctx: ExecContext) -> NodeResult:
    if not ctx.request.image_b64:
        return _res(node, ok=False, error="no image provided")
    spec = resolve("vision")
    if spec is None:
        large = resolve("large")
        spec = large if (large is not None and large.vision) else None
    if spec is None:
        return _res(node, ok=False, error="no vision model configured")
    q = ctx.request.query
    prompt = (f'The user asks: "{q}"\n\nGive a detailed, factual description of everything in the image '
              "that is relevant to this question. Transcribe any visible text and numbers exactly, and "
              "report chart or table values precisely. Do not speculate beyond what is visible.")
    r = await chat(spec, [{"role": "user", "content": prompt}], max_tokens=700, temperature=0.1,
                   image_b64=ctx.request.image_b64)
    return _res(node, output=r.text, tokens_in=r.tokens_in, tokens_out=r.tokens_out,
                cost_usd=r.cost_usd, model=r.model, provider=r.provider, latency_ms=r.latency_ms)


@register("audio.transcribe", description="Speech-to-text transcription", nominal_ms=1500)
async def audio_transcribe(node: NodeSpec, ctx: ExecContext) -> NodeResult:
    if not ctx.request.audio_b64:
        return _res(node, ok=False, error="no audio provided")
    r = await transcribe(ctx.request.audio_b64)
    return _res(node, output=r.text, tokens_in=r.tokens_in, tokens_out=r.tokens_out,
                cost_usd=r.cost_usd, model=r.model, provider=r.provider, latency_ms=r.latency_ms)
