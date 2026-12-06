"""Core data contracts shared by every NeuroRoute module.

Everything that crosses a module boundary is defined here, so components,
planner, executor, API and UI all speak the same language.
"""
from __future__ import annotations

import time
import uuid
from enum import Enum
from typing import Any, Literal, Optional

from pydantic import BaseModel, Field


# --------------------------------------------------------------------------- input
class Budget(BaseModel):
    """Hard limits for one request. The planner allocates within these."""
    max_latency_ms: int = 8000
    max_cost_usd: float = 0.01
    max_tokens: int = 6000
    max_escalations: int = 2
    target_confidence: float = 0.75


class InferenceRequest(BaseModel):
    query: str
    image_b64: Optional[str] = None      # base64 image (png/jpg) for vision
    audio_b64: Optional[str] = None      # base64 audio (wav/mp3) for speech
    context_docs: list[str] = Field(default_factory=list)  # optional user-supplied docs
    budget: Budget = Field(default_factory=Budget)
    mode: Literal["adaptive", "fixed_small", "fixed_large", "fixed_rag", "fixed_ensemble"] = "adaptive"
    request_id: str = Field(default_factory=lambda: uuid.uuid4().hex[:12])


# --------------------------------------------------------------------- estimation
class TaskType(str, Enum):
    CHAT = "chat"            # greetings, trivial
    FACTUAL = "factual"      # closed-book knowledge
    RETRIEVAL = "retrieval"  # needs docs / multi-hop
    MATH = "math"            # arithmetic / quantitative
    CODE = "code"
    REASONING = "reasoning"
    VISION = "vision"
    AUDIO = "audio"


class ComplexityProfile(BaseModel):
    """Output of the Complexity Estimator. All scores in [0, 1]."""
    difficulty: float
    risk: float
    needs_retrieval: float
    needs_tool: float
    task_type: TaskType
    tool_hint: Optional[str] = None             # e.g. "calculator", "datetime", "unit_convert"
    risk_domain: Optional[str] = None           # e.g. "medical", "legal", "financial"
    modalities: list[str] = Field(default_factory=lambda: ["text"])
    signals: dict[str, float] = Field(default_factory=dict)  # raw features, for explainability
    estimator_ms: float = 0.0


# ------------------------------------------------------------------------- graph
NodeKind = Literal["llm", "retriever", "tool", "vision", "audio", "verifier", "aggregator"]


class NodeSpec(BaseModel):
    """One step in a computational pathway."""
    id: str
    kind: NodeKind
    component: str                      # registry key, e.g. "llm.small", "tool.calculator"
    depends_on: list[str] = Field(default_factory=list)
    params: dict[str, Any] = Field(default_factory=dict)
    label: str = ""                     # human-readable, shown in UI


class ExecutionGraph(BaseModel):
    """A DAG designed by the planner for one input."""
    pathway: str                        # name of the pathway template, e.g. "rag_medium"
    tier: int                           # 0 = cheapest ... higher = more compute
    nodes: list[NodeSpec]
    answer_node: str                    # node whose output is the candidate answer
    rationale: str = ""                 # why the planner chose this
    est_latency_ms: float = 0.0
    est_cost_usd: float = 0.0


# --------------------------------------------------------------------- execution
class NodeResult(BaseModel):
    node_id: str
    component: str
    kind: NodeKind
    output: Any = None                  # str for llm/tool; list[dict] for retriever; dict for verifier
    ok: bool = True
    error: Optional[str] = None
    latency_ms: float = 0.0
    tokens_in: int = 0
    tokens_out: int = 0
    cost_usd: float = 0.0
    model: Optional[str] = None         # concrete model id used
    provider: Optional[str] = None
    meta: dict[str, Any] = Field(default_factory=dict)  # e.g. logprob stats, scores


class ConfidenceReport(BaseModel):
    score: float                        # calibrated [0, 1]
    signals: dict[str, float]           # individual signal values
    passed: bool
    reason: str = ""


class AttemptRecord(BaseModel):
    """One graph execution inside the escalation loop."""
    attempt: int
    graph: ExecutionGraph
    results: list[NodeResult]
    answer: str
    confidence: ConfidenceReport
    latency_ms: float
    cost_usd: float
    tokens: int


class InferenceResponse(BaseModel):
    request_id: str
    answer: str
    profile: Optional[ComplexityProfile] = None
    attempts: list[AttemptRecord]
    final_confidence: float
    stop_reason: str                    # "confident" | "budget_latency" | "budget_cost" | "max_escalations" | "no_gain" | "fixed"
    total_latency_ms: float
    total_cost_usd: float
    total_tokens: int
    mode: str


# ------------------------------------------------------------------------ events
class TraceEvent(BaseModel):
    """Streamed to the UI (SSE) as the engine progresses."""
    type: Literal[
        "estimate", "plan", "node_start", "node_end",
        "confidence", "escalate", "final", "error",
    ]
    request_id: str
    data: dict[str, Any] = Field(default_factory=dict)
    ts: float = Field(default_factory=time.time)
