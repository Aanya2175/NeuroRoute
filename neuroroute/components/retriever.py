"""Dense retriever component (FAISS + fastembed)."""
from __future__ import annotations

import json
import threading
import time

import numpy as np

from ..config import INDEX_DIR
from ..runtime.embeddings import embed
from ..types import NodeResult, NodeSpec
from .base import ExecContext, register

_state: dict = {}
_lock = threading.Lock()


def _load():
    if "index" not in _state:
        with _lock:
            if "index" not in _state:
                import faiss
                idx = faiss.read_index(str(INDEX_DIR / "faiss.index"))
                with open(INDEX_DIR / "passages.jsonl", encoding="utf-8") as f:
                    passages = [json.loads(l) for l in f if l.strip()]
                _state["passages"] = passages
                _state["index"] = idx
    return _state["index"], _state["passages"]


def search(query: str, k: int = 4, extra_docs: list[str] | None = None) -> list[dict]:
    """Top-k passages as [{title, text, score}], optionally merged with ad-hoc docs."""
    index, passages = _load()
    qv = embed([query])
    scores, ids = index.search(qv, k)
    hits = [{"title": passages[i]["title"], "text": passages[i]["text"], "score": float(s)}
            for s, i in zip(scores[0], ids[0]) if i >= 0]
    if extra_docs:
        dv = embed(extra_docs)
        sc = (dv @ qv[0]).tolist()
        hits += [{"title": f"user_doc_{j + 1}", "text": d, "score": float(s)}
                 for j, (d, s) in enumerate(zip(extra_docs, sc))]
        hits.sort(key=lambda h: -h["score"])
        hits = hits[:k]
    return hits


@register("retriever.dense", description="Dense passage retrieval (bge-small + FAISS) over the knowledge corpus",
          nominal_ms=40)
async def retriever_dense(node: NodeSpec, ctx: ExecContext) -> NodeResult:
    t0 = time.perf_counter()
    query = ctx.request.query
    for r in ctx.upstream(node, "audio"):
        if r.ok and isinstance(r.output, str) and r.output.strip():
            query = r.output
            break
    k = int(node.params.get("k", 4))
    hits = search(query, k, ctx.request.context_docs or None)
    scores = [h["score"] for h in hits]
    return NodeResult(
        node_id=node.id, component=node.component, kind="retriever", output=hits,
        latency_ms=(time.perf_counter() - t0) * 1000, cost_usd=0.0,
        meta={"top_score": max(scores) if scores else 0.0,
              "mean_score": float(np.mean(scores)) if scores else 0.0, "k": k})
