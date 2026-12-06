"""LLM answerers (small/medium/large), the verifier and the aggregator."""
from __future__ import annotations

import asyncio
import json
import re
from typing import Optional

from ..scoring.answers import answers_agree, extract_final
from ..runtime.providers import LLMResponse, chat, resolve
from ..types import NodeResult, NodeSpec
from .base import ExecContext, register

MAX_TOKENS = {"small": 300, "medium": 1200, "large": 2000}  # gpt-oss counts reasoning tokens

BASE_SYSTEM = (
    "You are a precise, helpful assistant. Think briefly, then answer. "
    "Always end your reply with a single line of the form 'Final answer: <short answer>'. "
    "For multiple-choice questions the final answer is just the option letter."
)
RISK_SYSTEM = (
    " This question is in a high-stakes domain ({domain}). Be accurate and conservative, "
    "do not invent facts, and note when professional advice is needed."
)


def _context_block(node: NodeSpec, ctx: ExecContext) -> tuple[str, str]:
    """Build (query, extra_context) from upstream results."""
    query = ctx.request.query
    parts: list[str] = []
    for r in ctx.upstream(node):
        if not r.ok:
            continue
        if r.kind == "audio" and r.output:
            query = f"{r.output}\n\n(Transcribed from the user's audio. Original text field: {ctx.request.query})" \
                if ctx.request.query else str(r.output)
        elif r.kind == "retriever" and r.output:
            docs = "\n".join(f"[{i + 1}] {d['title']}: {d['text']}" for i, d in enumerate(r.output))
            parts.append(f"Retrieved passages (use them if relevant, cite [n]):\n{docs}")
        elif r.kind == "tool" and r.output is not None:
            parts.append(f"Tool result from {r.component}: {r.output}")
        elif r.kind == "vision" and r.output:
            parts.append(f"Description of the attached image:\n{r.output}")
    return query, "\n\n".join(parts)


def _messages(node: NodeSpec, ctx: ExecContext) -> list[dict]:
    query, extra = _context_block(node, ctx)
    system = BASE_SYSTEM
    prof = ctx.profile
    if node.component == "llm.small":
        system += " Be concise: at most three short sentences before the final answer line."
    if prof and prof.risk >= 0.5 and prof.risk_domain:
        system += RISK_SYSTEM.format(domain=prof.risk_domain)
    user = f"{extra}\n\nQuestion: {query}" if extra else query
    return [{"role": "system", "content": system}, {"role": "user", "content": user}]


async def _llm_node(tier: str, node: NodeSpec, ctx: ExecContext) -> NodeResult:
    res = await _llm_node_once(tier, node, ctx)
    if not res.ok and "daily quota exhausted" in (res.error or ""):
        res = await _llm_node_once(tier, node, ctx)   # tier now resolves to its next available model
        res.meta["failover"] = True
    return res


async def _llm_node_once(tier: str, node: NodeSpec, ctx: ExecContext) -> NodeResult:
    spec = resolve(tier)
    if spec is None:
        return NodeResult(node_id=node.id, component=node.component, kind="llm", ok=False,
                          error=f"no model available for tier '{tier}'")
    msgs = _messages(node, ctx)
    samples = int(node.params.get("samples", 1))
    max_tokens = int(node.params.get("max_tokens", MAX_TOKENS[tier]))
    # Direct image input when the bound model is multimodal and no separate vision node ran.
    image = ctx.request.image_b64 if (spec.vision and ctx.request.image_b64
                                      and not ctx.upstream(node, "vision")) else None
    calls = [chat(spec, msgs, max_tokens=max_tokens, temperature=0.2 if i == 0 else 0.8, image_b64=image)
             for i in range(samples)]
    raw = await asyncio.gather(*calls, return_exceptions=True)
    outs: list[LLMResponse] = [o for o in raw if isinstance(o, LLMResponse) and o.text]
    if not outs:
        errs = "; ".join(str(o)[:200] for o in raw if isinstance(o, Exception)) or "empty completion"
        # latency_ms=1: the failed provider calls took ~no compute; time spent queueing on rate
        # limits is excluded everywhere, so it must not leak in through the wall-clock fallback.
        return NodeResult(node_id=node.id, component=node.component, kind="llm", ok=False, latency_ms=1.0,
                          error=f"all samples failed: {errs}", model=spec.model, provider=spec.provider)
    finals = [extract_final(o.text) for o in outs]
    agree = sum(answers_agree(finals[0], f) for f in finals) / len(finals)
    return NodeResult(
        node_id=node.id, component=node.component, kind="llm", output=outs[0].text,
        latency_ms=max(o.latency_ms for o in outs) if spec.provider != "ollama" else sum(o.latency_ms for o in outs),
        tokens_in=sum(o.tokens_in for o in outs), tokens_out=sum(o.tokens_out for o in outs),
        cost_usd=sum(o.cost_usd for o in outs), model=spec.model, provider=spec.provider,
        meta={"tier": tier, "samples": len(outs), "finals": finals, "self_agreement": agree},
    )


@register("llm.small", description="Small fast LLM: cheap first pass", nominal_ms=400)
async def llm_small(node: NodeSpec, ctx: ExecContext) -> NodeResult:
    return await _llm_node("small", node, ctx)


@register("llm.medium", description="Medium LLM: balanced reasoning, used with RAG/tools", nominal_ms=900)
async def llm_medium(node: NodeSpec, ctx: ExecContext) -> NodeResult:
    return await _llm_node("medium", node, ctx)


@register("llm.large", description="Large LLM: strongest reasoning, highest cost", nominal_ms=1800)
async def llm_large(node: NodeSpec, ctx: ExecContext) -> NodeResult:
    return await _llm_node("large", node, ctx)


# ----------------------------------------------------------------------- verifier
VERIFIER_PROMPT = """You are a strict verifier. Check candidate answers to the question below.
{context}
Question: {query}

Candidates:
{candidates}

Judge factual and logical correctness. Respond ONLY with JSON:
{{"best": <candidate number>, "verdict": "correct" | "incorrect" | "uncertain",
  "confidence": <0..1 that the best candidate's final answer is correct>,
  "issues": "<short note>", "corrected_answer": "<short corrected final answer or empty>"}}"""


def _parse_json(text: str) -> Optional[dict]:
    m = re.search(r"\{.*\}", text, re.S)
    if not m:
        return None
    try:
        return json.loads(m.group(0))
    except json.JSONDecodeError:
        return None


@register("verifier.judge", description="Independent model (different family) that grades candidate answers",
          nominal_ms=900)
async def verifier_judge(node: NodeSpec, ctx: ExecContext) -> NodeResult:
    spec = resolve("verifier")
    if spec is None:
        return NodeResult(node_id=node.id, component=node.component, kind="verifier", ok=False,
                          error="no verifier model available")
    cands = [r for r in ctx.upstream(node, "llm") if r.ok] + \
            [r for r in ctx.upstream(node, "tool") if r.ok and r.output is not None]
    if not cands:
        return NodeResult(node_id=node.id, component=node.component, kind="verifier", ok=False,
                          error="no candidates to verify")
    query, extra = _context_block(node, ctx)
    # include retrieval from the candidate nodes' own upstreams
    if not extra:
        docs = [r for r in ctx.results.values() if r.kind == "retriever" and r.ok and r.output]
        if docs:
            extra = "Reference passages:\n" + "\n".join(f"- {d['title']}: {d['text'][:400]}" for d in docs[-1].output)
    cand_txt = "\n".join(f"[{i + 1}] ({c.component}) {str(c.output)[-900:]}" for i, c in enumerate(cands))
    prompt = VERIFIER_PROMPT.format(context=extra, query=query, candidates=cand_txt)
    try:
        out = await chat(spec, [{"role": "user", "content": prompt}], max_tokens=600, temperature=0.0,
                         json_mode=spec.provider != "anthropic")
    except Exception as e:  # quota failover for the verifier tier
        spec = resolve("verifier")
        if spec is None:
            raise
        out = await chat(spec, [{"role": "user", "content": prompt}], max_tokens=600, temperature=0.0)
    j = _parse_json(out.text) or {"best": 1, "verdict": "uncertain", "confidence": 0.5, "issues": "unparseable"}
    try:
        best = min(max(int(j.get("best", 1)), 1), len(cands))
    except (TypeError, ValueError):
        best = 1
    conf = float(j.get("confidence", 0.5) or 0.5)
    verdict = str(j.get("verdict", "uncertain")).lower()
    return NodeResult(
        node_id=node.id, component=node.component, kind="verifier",
        output={"best": best, "best_node": cands[best - 1].node_id, "verdict": verdict,
                "confidence": max(0.0, min(conf, 1.0)), "issues": j.get("issues", ""),
                "corrected_answer": j.get("corrected_answer", "") or ""},
        latency_ms=out.latency_ms, tokens_in=out.tokens_in, tokens_out=out.tokens_out,
        cost_usd=out.cost_usd, model=spec.model, provider=spec.provider,
    )


# --------------------------------------------------------------------- aggregator
@register("aggregator.select", description="Selects/merges the final answer from candidates and verifier",
          nominal_ms=1)
async def aggregator_select(node: NodeSpec, ctx: ExecContext) -> NodeResult:
    ups = ctx.upstream(node)
    ver = next((r for r in ups if r.kind == "verifier" and r.ok), None)
    cands = [r for r in ups if r.kind in ("llm", "tool") and r.ok and r.output is not None]
    if not cands:
        return NodeResult(node_id=node.id, component=node.component, kind="aggregator", ok=False,
                          error="no candidate answers")
    chosen = cands[0]
    how = "first"
    prefer = node.params.get("prefer")
    if ver is not None:
        chosen = next((c for c in cands if c.node_id == ver.output["best_node"]), chosen)
        how = "verifier_best"
        corr = ver.output.get("corrected_answer", "")
        if ver.output["verdict"] == "incorrect" and corr and ver.output["confidence"] >= 0.6:
            text = f"{chosen.output}\n\n_Verifier correction: {ver.output['issues']}_\n\nFinal answer: {corr}"
            return NodeResult(node_id=node.id, component=node.component, kind="aggregator", output=text,
                              meta={"how": "verifier_corrected", "chosen": chosen.node_id})
    elif prefer:
        pref = next((c for c in cands if c.kind == prefer), None)
        if pref is not None:
            chosen, how = pref, f"prefer_{prefer}"
    text = str(chosen.output)
    if chosen.kind == "tool":
        # Tools return a bare value: give it a readable explanation from the parallel LLM, if any.
        llm = next((c for c in cands if c.kind == "llm"), None)
        explanation = llm.output.rsplit("Final answer", 1)[0].strip() if llm is not None else ""
        text = (f"{explanation}\n\n" if explanation else "") + \
               f"Computed with {chosen.component} (program-aided).\n\nFinal answer: {chosen.output}"
    return NodeResult(node_id=node.id, component=node.component, kind="aggregator", output=text,
                      meta={"how": how, "chosen": chosen.node_id})
