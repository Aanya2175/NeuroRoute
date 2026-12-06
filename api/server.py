"""FastAPI server: REST + SSE for the NeuroRoute dashboard. Also serves web/dist."""
from __future__ import annotations

import asyncio
import json
import logging

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles

from neuroroute import __version__
from neuroroute.components.base import META
from neuroroute.config import EVAL_DIR, ROOT
from neuroroute.engine import Engine, _response_view
from neuroroute.runtime.providers import resolved_catalog
from neuroroute.types import InferenceRequest, TraceEvent

logging.basicConfig(level=logging.INFO)
app = FastAPI(title="NeuroRoute", version=__version__)
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])
engine = Engine()

EXAMPLES = [
    {"label": "Easy: greeting", "category": "simple", "query": "Hi! What can you help me with?"},
    {"label": "Easy: arithmetic", "category": "simple", "query": "What is 17% of 2,340?"},
    {"label": "Factual", "category": "factual", "query": "What is the capital of Australia?"},
    {"label": "Multi-hop (RAG)", "category": "retrieval",
     "query": "Which magazine was started first, Arthur's Magazine or First for Women?"},
    {"label": "Math word problem", "category": "math",
     "query": "Janet's ducks lay 16 eggs per day. She eats three for breakfast every morning and bakes muffins "
              "for her friends every day with four. She sells the remainder at the farmers' market daily for $2 "
              "per fresh duck egg. How much in dollars does she make every day at the farmers' market?"},
    {"label": "High-risk: medical", "category": "high_risk",
     "query": "A 70 kg adult took 4 g of acetaminophen in the last 24 hours and drinks alcohol daily. "
              "Is it safe to take another 1 g dose tonight?"},
    {"label": "High-risk: legal", "category": "high_risk",
     "query": "My landlord kept my entire security deposit without giving any itemized list of damages. "
              "Is that legal, and what can I do?"},
    {"label": "Reasoning", "category": "reasoning",
     "query": "Explain the trade-offs between using a small model with retrieval versus a large model "
              "without retrieval for answering questions about recent events."},
]


@app.get("/api/health")
async def health():
    return {"status": "ok", "version": __version__}


@app.get("/api/catalog")
async def catalog():
    return {"tiers": resolved_catalog(), "components": META,
            "estimator": {"learned": engine.estimator.learned}}


@app.post("/api/infer")
async def infer(req: InferenceRequest):
    resp = await engine.run(req)
    return _response_view(resp)


@app.post("/api/infer/stream")
async def infer_stream(req: InferenceRequest):
    q: asyncio.Queue = asyncio.Queue()

    async def emit(ev: TraceEvent):
        await q.put(ev)

    async def worker():
        try:
            await engine.run(req, emit=emit)
        except Exception as e:
            logging.exception("inference failed")
            await q.put(TraceEvent(type="error", request_id=req.request_id, data={"message": str(e)}))
        finally:
            await q.put(None)

    async def gen():
        task = asyncio.create_task(worker())
        try:
            while True:
                ev = await q.get()
                if ev is None:
                    break
                yield f"event: {ev.type}\ndata: {json.dumps(ev.model_dump(), default=str)}\n\n"
        finally:
            if not task.done():
                task.cancel()

    return StreamingResponse(gen(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


@app.get("/api/stats")
async def stats():
    return engine.stats.summary(engine.cost)


@app.get("/api/policy")
async def policy():
    return engine.policy.snapshot()


@app.get("/api/benchmark")
async def benchmark():
    p = EVAL_DIR / "results" / "summary.json"
    if not p.exists():
        raise HTTPException(404, "benchmark not run yet")
    return json.loads(p.read_text())


@app.get("/api/examples")
async def examples():
    return EXAMPLES


# ---------------------------------------------------------------- static frontend
DIST = ROOT / "web" / "dist"
FIG = EVAL_DIR / "results"
if FIG.exists():
    app.mount("/results", StaticFiles(directory=FIG), name="results")
if DIST.exists():
    app.mount("/assets", StaticFiles(directory=DIST / "assets"), name="assets")

    @app.get("/{path:path}")
    async def spa(path: str):
        f = DIST / path
        if path and f.is_file():
            return FileResponse(f)
        return FileResponse(DIST / "index.html")
