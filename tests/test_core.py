"""Offline tests of NeuroRoute's routing core (no network)."""
from neuroroute.scoring.answers import answers_agree, extract_final
from neuroroute.scoring.confidence import assess
from neuroroute.engine import critical_path_ms
from neuroroute.routing.estimator import heuristic_profile
from neuroroute.routing.planner import PATHWAYS, build_graph
from neuroroute.routing.policy import DIM, LinUCBPolicy, context_vector
from neuroroute.types import (ComplexityProfile, InferenceRequest, NodeResult, TaskType)


def prof(q):
    return heuristic_profile(InferenceRequest(query=q))


def test_estimator_task_types():
    assert prof("Hi there!").task_type == TaskType.CHAT
    assert prof("What is 17% of 2340?").tool_hint == "calculator"
    assert prof("Convert 5 km to miles").tool_hint == "unit_convert"
    p = prof("Tom has 3 boxes with 12 apples each. He gives away 7 apples. How many apples are left?")
    assert p.task_type == TaskType.MATH and p.tool_hint == "python_math" and p.needs_tool > 0.5
    p = prof("Which band was formed first, the band that recorded Nevermind or the band that recorded OK Computer?")
    assert p.task_type == TaskType.RETRIEVAL and p.needs_retrieval > 0.5


def test_estimator_risk():
    p = prof("Is it safe to take 2 g of acetaminophen with alcohol? What dose is safe?")
    assert p.risk >= 0.6 and p.risk_domain == "medical"
    assert prof("What is the capital of Japan?").risk < 0.2


def test_graph_shapes():
    p = prof("A shop sells 4 pens for $3. How much do 20 pens cost in total?")
    g = build_graph("tool_medium", p, 1, has_audio=False)
    kinds = {n.kind for n in g.nodes}
    assert {"tool", "llm", "aggregator"} <= kinds and g.answer_node.endswith("agg")
    g = build_graph("ensemble_verified", p, 2, has_audio=True)
    assert g.nodes[0].component == "audio.transcribe"
    assert all(n.id.startswith("a2.") for n in g.nodes)
    ver = next(n for n in g.nodes if n.kind == "verifier")
    assert len(ver.depends_on) >= 3       # stt + two models (+ tool)


def test_all_templates_build():
    p = ComplexityProfile(difficulty=0.5, risk=0.1, needs_retrieval=0.6, needs_tool=0.7,
                          task_type=TaskType.MATH, tool_hint="python_math")
    for name in PATHWAYS:
        g = build_graph(name, p, 1, has_audio=False)
        ids = {n.id for n in g.nodes}
        assert g.answer_node in ids
        seen = set()
        for n in g.nodes:                 # topological order
            assert all(d in seen for d in n.depends_on)
            seen.add(n.id)


def test_confidence_gate_high_risk_unverified():
    p = ComplexityProfile(difficulty=0.3, risk=0.9, needs_retrieval=0, needs_tool=0, task_type=TaskType.FACTUAL)
    g = build_graph("direct_large", p, 1, False)
    res = {g.answer_node: NodeResult(node_id=g.answer_node, component="llm.large", kind="llm",
                                     output="It is fine.\nFinal answer: yes")}
    rep = assess(g, res, p, threshold=0.75)
    assert not rep.passed and "verification" in rep.reason


def test_confidence_tool_agreement():
    p = prof("Sara buys 3 books at $12 each and 2 pens at $1.50 each. How much does she spend?")
    g = build_graph("tool_medium", p, 1, False)
    ids = {n.kind: n.id for n in g.nodes}
    res = {ids["tool"]: NodeResult(node_id=ids["tool"], component="tool.python_math", kind="tool", output="39"),
           ids["llm"]: NodeResult(node_id=ids["llm"], component="llm.medium", kind="llm",
                                  output="3*12 + 2*1.5 = 39\nFinal answer: $39"),
           ids["aggregator"]: NodeResult(node_id=ids["aggregator"], component="aggregator.select",
                                         kind="aggregator", output="Final answer: 39")}
    rep = assess(g, res, p, threshold=0.75)
    assert rep.signals["tool_agreement"] == 1.0


def test_answers_agree():
    assert answers_agree("397.8", "17% of 2340 is 397.8")
    assert answers_agree("C", "C. Polysomnography")
    assert not answers_agree("B", "D")
    assert extract_final("blah\nFinal answer: Canberra") == "Canberra"


def test_critical_path_excludes_parallel_sum():
    p = prof("A shop sells 4 pens for $3. How much do 20 pens cost?")
    g = build_graph("tool_medium", p, 1, False)
    lat = {"tool": 900.0, "llm": 400.0, "aggregator": 1.0}
    res = {n.id: NodeResult(node_id=n.id, component=n.component, kind=n.kind, latency_ms=lat[n.kind]) for n in g.nodes}
    assert critical_path_ms(g, res) == 901.0      # parallel branches → max, not sum


def test_bandit_learns_preference(tmp_path, monkeypatch):
    import neuroroute.routing.policy as pol
    monkeypatch.setattr(pol, "POLICY_PATH", tmp_path / "p.json")
    b = LinUCBPolicy(["cheap", "big"])
    easy = context_vector(prof("What is the capital of Japan?"))
    assert easy.shape == (DIM,)
    for _ in range(20):
        b.update("cheap", easy, 0.9)
        b.update("big", easy, 0.6)
    assert b.score("cheap", easy, explore=False)[0] > b.score("big", easy, explore=False)[0]
