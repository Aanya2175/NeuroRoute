"""Component contract + registry.

A component is an async callable `(node, ctx) -> NodeResult`. Register with
`@register("kind.name")`. The planner refers to components only by key, so new
models/tools plug in without touching routing code.
"""
from __future__ import annotations

import time
import traceback
from dataclasses import dataclass, field
from typing import Any, Awaitable, Callable, Optional

from ..types import ComplexityProfile, InferenceRequest, NodeResult, NodeSpec


@dataclass
class ExecContext:
    request: InferenceRequest
    profile: Optional[ComplexityProfile]
    results: dict[str, NodeResult] = field(default_factory=dict)   # node_id -> result (upstream outputs)
    scratch: dict[str, Any] = field(default_factory=dict)          # shared memory across attempts

    def upstream(self, node: NodeSpec, kind: Optional[str] = None) -> list[NodeResult]:
        out = [self.results[d] for d in node.depends_on if d in self.results]
        return [r for r in out if kind is None or r.kind == kind]


ComponentFn = Callable[[NodeSpec, ExecContext], Awaitable[NodeResult]]
REGISTRY: dict[str, ComponentFn] = {}
# Static metadata used by the planner/UI (description, nominal latency in ms).
META: dict[str, dict[str, Any]] = {}


def register(key: str, *, description: str = "", nominal_ms: float = 0.0):
    def deco(fn: ComponentFn) -> ComponentFn:
        REGISTRY[key] = fn
        META[key] = {"description": description, "nominal_ms": nominal_ms}
        return fn
    return deco


async def run_component(node: NodeSpec, ctx: ExecContext) -> NodeResult:
    fn = REGISTRY.get(node.component)
    if fn is None:
        return NodeResult(node_id=node.id, component=node.component, kind=node.kind,
                          ok=False, error=f"component '{node.component}' not registered")
    t0 = time.perf_counter()
    try:
        res = await fn(node, ctx)
    except Exception as e:  # a failing node must never crash the request
        res = NodeResult(node_id=node.id, component=node.component, kind=node.kind, ok=False,
                         error=f"{type(e).__name__}: {e}", meta={"trace": traceback.format_exc(limit=3)})
    if not res.latency_ms:
        res.latency_ms = (time.perf_counter() - t0) * 1000
    return res
