// NeuroRoute hackathon deck, black / restrained theme.
// Every number comes from JSON files read at build time.
// Rebuild:  node deck/build_deck_black.js   (writes deck/NeuroRoute_black.pptx)
const fs = require("fs");
const path = require("path");
process.env.NODE_PATH = path.join(__dirname, "node_modules") + path.delimiter + (process.env.NODE_PATH || "");
require("module").Module._initPaths();
const pptxgen = require("pptxgenjs");
const JSZip = require("jszip");
const SKILL = "C:/Users/aanya/.claude/skills/synced/69c7a2a8-2e10-463b-b50f-a3297ad8acfd_270b5a8b-12c1-4c29-939f-147a49753da4/pptx";
const { applyTheme } = require(SKILL + "/scripts/apply_theme.js");

// ---------- links (empty string = "Link to be added") ----------
const LINKS = { repo: "https://github.com/Aanya2175/NeuroRoute", video: "", demo: "" };

const ROOT = process.env.NR_ROOT || path.resolve(__dirname, "..");
const OUT = process.env.NR_OUT || path.join(__dirname, "NeuroRoute_black.pptx");

// ---------- data ----------
const readJSON = (rel, fallback = null) => {
  try { return JSON.parse(fs.readFileSync(path.join(ROOT, rel), "utf8")); } catch (e) { return fallback; }
};
const SUMMARY = readJSON("eval/results/summary.json", { modes: {} });
const TRAIN = readJSON("eval/results/training_summary.json");
const SCEN = readJSON("eval/results/scenarios.json");
const META = readJSON("data/index/meta.json", {});
const REPLAY = readJSON("eval/results/main/replay.json");
const SCREENS = readJSON("deck/assets/screens.json", {});
const MODES = SUMMARY.modes || {};
const FIG = (n) => path.join(ROOT, "eval/results/main/figures", n);
const ASSET = (n) => path.join(__dirname, "assets", n + ".png");

const MODE_ORDER = ["adaptive", "fixed_small", "fixed_large", "fixed_rag", "fixed_ensemble"];
const MODE_LABEL = { adaptive: "NeuroRoute", fixed_small: "Fixed small", fixed_large: "Fixed large", fixed_rag: "Fixed RAG", fixed_ensemble: "Fixed ensemble" };
const ov = (m) => (MODES[m] && MODES[m].overall) || null;
const DONE = MODE_ORDER.filter((m) => ov(m)); // fixed_ensemble was not run, so it is never shown as 0
const PENDING = "pending";
const pct = (x, d = 0) => (x == null ? PENDING : (100 * x).toFixed(d) + "%");
const ms = (x) => (x == null ? PENDING : x >= 1000 ? (x / 1000).toFixed(2) + " s" : Math.round(x) + " ms");
const usd = (x, d = 5) => (x == null ? PENDING : "$" + x.toFixed(d));
const num = (x) => (x == null ? PENDING : Math.round(x).toLocaleString("en-US"));
const secs = (x) => (x == null ? PENDING : x >= 120 ? (x / 60).toFixed(1) + " min" : Math.round(x) + " s");

const A = ov("adaptive"), FL = ov("fixed_large"), FS = ov("fixed_small");
const cmp = (SUMMARY.comparison && SUMMARY.comparison.adaptive_vs_fixed_large && SUMMARY.comparison.adaptive_vs_fixed_large.overall) || null;
const red = (b, a) => (b ? (100 * (b - a)) / b : null);
const H = { acc: cmp ? cmp.accuracy_delta_points : A && FL ? 100 * (A.accuracy - FL.accuracy) : null };
const RP = (() => {
  if (!REPLAY) return null;
  const fl = REPLAY.fixed_large, pts = REPLAY.points;
  const eq = pts.filter((p) => p.overall.accuracy >= fl.accuracy).sort((a, b) => a.overall.avg_cost_usd - b.overall.avg_cost_usd)[0];
  const lo = pts.slice().sort((a, b) => a.overall.avg_cost_usd - b.overall.avg_cost_usd)[0];
  return { n: REPLAY.n_items, eq, lo, fl };
})();

// ---------- palette and type ----------
const BG = "0A0A0A", TXT = "EDEDED", GREY = "8A8A8F", LINE = "3A3A3F", ACC = "3DD68C";
const BAR = "4A4A50"; // bar fill for non-NeuroRoute series: a lifted LINE grey so bars read on near-black
const FONT = "Arial";
const MINUS = "\u2212";

const THEME = {
  name: "NeuroRoute Black",
  headFontFace: FONT,
  bodyFontFace: FONT,
  colors: { dk1: BG, lt1: TXT, dk2: LINE, lt2: GREY, accent1: ACC, accent2: GREY, accent3: LINE, accent4: TXT, accent5: BAR, accent6: GREY, hlink: ACC, folHlink: GREY },
};

const pres = new pptxgen();
pres.layout = "LAYOUT_16x9"; // 10 x 5.625 in
pres.theme = { headFontFace: FONT, bodyFontFace: FONT };
pres.title = "NeuroRoute: self-optimizing AI inference architecture";
pres.author = "[Your name]";
pres.subject = "Hackathon submission, AI track";
const S = pres.ShapeType;

// ---------- sections ----------
const SECS = [
  { title: "01 Basic information", tab: "01", kick: "01  Basic information", name: "Basic information" },
  { title: "02 Problem & context", tab: "02", kick: "02  Problem & context", name: "Problem & context" },
  { title: "03 Solution overview", tab: "03", kick: "03  Solution overview", name: "Solution overview" },
  { title: "04 AI", tab: "04", kick: "04  AI", name: "AI" },
  { title: "05 Impact & demo", tab: "05", kick: "05  Impact & demo", name: "Impact & demo" },
  { title: "AI-track checklist", tab: "AI", kick: "AI-track checklist", name: "AI-track checklist" },
];
const PLAN = [];
const add = (sec, fn, extra = {}) => PLAN.push(Object.assign({ sec, fn }, extra));
const SLIDE_OF = [];
let AGENDA_NO = 2;
const jump = (n, tip) => ({ slide: n, tooltip: tip });

// ---------- layouts ----------
const L = 0.6, R = 9.4, W = R - L;
pres.defineSlideMaster({ title: "TITLE", background: { color: BG }, objects: [] });
pres.defineSlideMaster({
  title: "CONTENT",
  background: { color: BG },
  objects: [
    { placeholder: { options: { name: "title", type: "title", x: L, y: 0.74, w: W, h: 0.95, fontSize: 26, bold: true, fontFace: FONT, color: TXT, align: "left", valign: "top", margin: 0 }, text: "" } },
    { line: { x: L, y: 5.12, w: W, h: 0, line: { color: LINE, width: 0.75 } } },
    { text: { text: "NeuroRoute  |  Self-optimizing AI inference", options: { x: L, y: 5.2, w: 5, h: 0.22, fontSize: 9, fontFace: FONT, color: GREY, margin: 0, valign: "middle" } } },
  ],
  slideNumber: { x: R - 0.6, y: 5.2, w: 0.6, h: 0.22, fontSize: 9, fontFace: FONT, color: GREY, align: "right", margin: 0 },
});

// ---------- helpers ----------
let n = 0;
const nm = (p) => `${p}_${++n}`;
function txt(s, text, x, y, w, h, o = {}) {
  s.addText(text, Object.assign({ x, y, w, h, fontSize: 13, fontFace: FONT, color: TXT, margin: 0, valign: "top", isTextBox: true, objectName: nm("text") }, o));
}
// clickable text: a transparent rectangle with text and a shape-level link
function linkText(s, text, x, y, w, h, link, o = {}) {
  s.addText(text, Object.assign({ shape: S.rect, x, y, w, h, fill: { type: "none" }, line: { type: "none" }, fontSize: 13, fontFace: FONT, color: TXT, margin: 0, valign: "top", hyperlink: link, objectName: nm("link") }, o));
}
const hr = (s, x, y, w) => s.addShape(S.line, { x, y, w, h: 0, line: { color: LINE, width: 0.75 }, objectName: nm("rule") });
const vr = (s, x, y, h) => s.addShape(S.line, { x, y, w: 0, h, line: { color: LINE, width: 0.75 }, objectName: nm("rule") });
const label = (s, text, x, y, w, o = {}) => txt(s, String(text).toUpperCase(), x, y, w, 0.2, Object.assign({ fontSize: 10, bold: true, color: GREY, charSpacing: 2, valign: "middle" }, o));
// big number with a small label under it. accent is used on at most one number per slide.
function stat(s, x, y, w, value, labelText, o = {}) {
  const size = o.size || 44;
  const vh = (size / 72) * 1.2;
  const pend = value == null || value === PENDING;
  txt(s, pend ? PENDING : value, x, y, w, vh, { fontSize: pend ? 20 : size, bold: true, color: pend ? GREY : o.accent ? ACC : TXT, valign: "middle" });
  txt(s, labelText, x, y + vh + 0.04, w, o.lh || 0.4, { fontSize: o.ls || 12, color: GREY });
}
function picture(s, file, x, y, w, h, missing, iw, ih) {
  if (file && fs.existsSync(file)) {
    s.addImage(Object.assign({ path: file, x, y, w, h, objectName: nm("image"), altText: path.basename(file) }, iw ? { sizing: { type: "cover", w, h } } : {}));
    s.addShape(S.rect, { x, y, w, h, fill: { type: "none" }, line: { color: LINE, width: 0.75 }, objectName: nm("frame") });
  } else {
    s.addText(missing, { shape: S.rect, x, y, w, h, fill: { type: "none" }, line: { color: LINE, width: 0.75, dashType: "dash" }, color: GREY, fontSize: 11, fontFace: FONT, align: "center", valign: "middle", margin: 0.1, objectName: nm("placeholder") });
  }
}
// table with hairline row separators and no fills
const BORDER_NONE = { type: "none" };
const rule = [BORDER_NONE, BORDER_NONE, { type: "solid", pt: 0.75, color: LINE }, BORDER_NONE];
const th = (t, o = {}) => ({ text: String(t).toUpperCase(), options: Object.assign({ bold: true, color: GREY, fontSize: 10, border: rule }, o) });
const td = (t, o = {}) => ({ text: String(t), options: Object.assign({ color: TXT, border: rule }, o) });
const tblOpts = (o) => Object.assign({ fontSize: 12, fontFace: FONT, color: TXT, valign: "middle", margin: [0.02, 0.08, 0.02, 0] }, o);
const chartBase = () => ({
  catAxisLabelColor: GREY, catAxisLabelFontSize: 10, catAxisLabelFontFace: FONT,
  valAxisLabelColor: GREY, valAxisLabelFontSize: 10, valAxisLabelFontFace: FONT,
  valGridLine: { color: "26262A", size: 0.5 }, catGridLine: { style: "none" },
  catAxisLineShow: false, valAxisLineShow: false,
  showTitle: false, showLegend: false,
  showValue: true, dataLabelPosition: "outEnd", dataLabelColor: TXT, dataLabelFontSize: 10, dataLabelFontFace: FONT,
  barGapWidthPct: 70,
});

// section index (text only) at the top right + small Agenda link
function nav(s, cur) {
  const cw = 0.34, step = 0.38, aw = 0.55, gap = 0.2;
  const total = SECS.length * step - (step - cw) + gap + aw;
  let x = R - total;
  const y = 0.4, h = 0.22;
  SECS.forEach((sec, i) => {
    const on = i === cur;
    linkText(s, sec.tab, x, y, cw, h, jump(SLIDE_OF[i], "Go to " + sec.title), { fontSize: 10, bold: on, color: on ? ACC : GREY, valign: "middle", objectName: nm("nav") });
    x += step;
  });
  x += gap - (step - cw);
  linkText(s, "Agenda", x, y, aw, h, jump(AGENDA_NO, "Back to the agenda"), { fontSize: 10, bold: cur === -1, color: cur === -1 ? ACC : GREY, align: "right", valign: "middle", objectName: nm("nav") });
}
function content(sec, kicker, title, notes) {
  const s = pres.addSlide({ masterName: "CONTENT", sectionTitle: SECS[sec === -1 ? 0 : sec].title });
  nav(s, sec);
  label(s, kicker, L, 0.4, 5.6);
  s.addText(title, { placeholder: "title" });
  s.addNotes(notes);
  return s;
}
// list of rows separated by hairlines: [[a, b], ...]
function rowList(s, x, y, w, rh, items, aw, o = {}) {
  hr(s, x, y, w);
  items.forEach(([a, b], i) => {
    const yy = y + i * rh;
    txt(s, a, x, yy, aw - 0.15, rh, Object.assign({ fontSize: 13, bold: true, valign: "middle" }, o.aOpts || {}));
    txt(s, b, x + aw, yy, w - aw, rh, Object.assign({ fontSize: 12, color: GREY, valign: "middle" }, o.bOpts || {}));
    hr(s, x, yy + rh, w);
  });
}

// ======================================================================
// 01 BASIC INFORMATION
// ======================================================================
add(0, () => {
  const s = pres.addSlide({ masterName: "TITLE", sectionTitle: SECS[0].title });
  s.addNotes("Welcome. This is NeuroRoute, our entry in the AI track. The one-line pitch: every input gets its own compute path, instead of every input going through one fixed model. The personal details on this slide are placeholders to fill in before submission.");
  label(s, SECS[0].kick, L, 0.5, 5);
  txt(s, "NeuroRoute", L, 1.15, W, 1.0, { fontSize: 60, bold: true, valign: "middle" });
  txt(s, "Self-optimizing AI inference architecture", L, 2.2, W, 0.4, { fontSize: 22, color: TXT });
  txt(s, "Every input gets its own compute path.", L, 2.7, W, 0.35, { fontSize: 14, color: GREY });
  hr(s, L, 3.55, W);
  [["Full name", "[Your name]", false], ["Track name", "AI", true], ["Project ID", "[Project ID]", false]].forEach(([k, v, acc], i) => {
    const x = L + i * 3.0;
    label(s, k, x, 3.75, 2.6);
    txt(s, v, x, 4.05, 2.6, 0.4, { fontSize: 20, bold: true, color: acc ? ACC : TXT, valign: "middle" });
  });
  hr(s, L, 4.75, W);
  if (LINKS.repo) linkText(s, "github.com/Aanya2175/NeuroRoute", L, 4.9, 4.2, 0.25, { url: LINKS.repo, tooltip: "Open the GitHub repository" }, { fontSize: 11, color: GREY, valign: "middle" });
  else txt(s, "Link to be added", L, 4.9, 4.2, 0.25, { fontSize: 11, color: GREY, valign: "middle" });
  linkText(s, "Agenda", R - 1.5, 4.9, 1.5, 0.25, jump(AGENDA_NO, "Go to the agenda"), { fontSize: 11, color: TXT, align: "right", valign: "middle" });
});

// agenda
add(0, () => {
  const s = content(-1, "Agenda", "Six sections, one for each required item", "This is the map of the pitch. Each row jumps to the first slide of its section: basic info, problem and context, solution overview, the AI approach, impact and demo, and the AI-track checklist. Every slide after this one has a small section index at the top right that does the same thing.");
  const desc = ["Name, track and project ID", "The gap, who it affects, the seven decisions", "Architecture, stack and what was built", "Techniques, components and models", "Results, differentiators, demo and links", "Models, data, embeddings, tokens and latency"];
  const y0 = 1.85, rh = 0.5;
  hr(s, L, y0, W);
  SECS.forEach((sec, i) => {
    const y = y0 + i * rh;
    txt(s, sec.tab, L, y, 0.7, rh, { fontSize: 14, bold: true, color: GREY, valign: "middle" });
    txt(s, desc[i], 4.1, y, 4.2, rh, { fontSize: 12, color: GREY, valign: "middle" });
    txt(s, "Slide " + SLIDE_OF[i], R - 0.9, y, 0.9, rh, { fontSize: 12, color: GREY, align: "right", valign: "middle" });
    linkText(s, sec.name, L + 0.7, y, 3.3, rh, jump(SLIDE_OF[i], "Go to " + sec.title), { fontSize: 16, bold: true, valign: "middle" });
    hr(s, L, y + rh, W);
  });
}, { agenda: true });

// ======================================================================
// 02 PROBLEM & CONTEXT
// ======================================================================
add(1, () => {
  const cs = FS && FL ? (FL.avg_cost_usd / FS.avg_cost_usd).toFixed(1) + "x" : null;
  const ls = FS && FL ? (FL.avg_latency_ms / FS.avg_latency_ms).toFixed(1) + "x" : null;
  const hrk = MODES.fixed_small && MODES.fixed_small.per_category && MODES.fixed_small.per_category.high_risk;
  const s = content(1, SECS[1].kick, "A fixed pipeline overspends on easy queries and under-serves hard ones", "Most production AI stacks hard-wire input, model, output. A greeting is billed like a multi-hop legal question, while the hard question still gets one unverified pass. Teams end up choosing between overspending, always running the big model, and under-serving, always running the cheap one. Our users are platform and ML-infra teams serving LLM features, product teams whose traffic mixes trivial and expert queries, and regulated domains such as health, legal and finance. The numbers on the right are measured on our held-out test split: how much more the large model costs and how much slower it is than the small one, and how often the small model alone is right on high-risk questions.");
  label(s, "What a fixed pipeline does", L, 1.85, 4.2);
  const ex = [["\"Hi, how are you?\"", "Pays the large-model price in dollars and milliseconds"], ["A multi-step word problem", "One pass, with no tool and no check"], ["A medication dosage question", "One pass, with no retrieval and no verification"]];
  hr(s, L, 2.15, 4.2);
  ex.forEach(([a, b], i) => {
    const y = 2.15 + i * 0.58;
    txt(s, a, L, y + 0.07, 4.2, 0.24, { fontSize: 13, bold: true });
    txt(s, b, L, y + 0.32, 4.2, 0.22, { fontSize: 12, color: GREY });
    hr(s, L, y + 0.58, 4.2);
  });
  label(s, "Who it affects", L, 4.0, 4.2);
  txt(s, "Platform and ML-infra teams, product teams with mixed traffic, and regulated domains such as health, legal and finance.", L, 4.25, 4.2, 0.6, { fontSize: 12, color: TXT });
  vr(s, 5.0, 1.85, 3.0);
  const X = 5.4, RW = R - X;
  label(s, "Measured on the test split", X, 1.85, RW);
  [[cs, "Cost per query, large vs small model", false], [ls, "Average latency, large vs small model", false], [hrk ? pct(hrk.accuracy) : null, "High-risk accuracy, small model alone", true]].forEach(([v, l, acc], i) => {
    const y = 2.15 + i * 0.9;
    hr(s, X, y, RW);
    txt(s, v == null ? PENDING : v, X, y + 0.08, 1.9, 0.75, { fontSize: v == null ? 20 : 40, bold: true, color: v == null ? GREY : acc ? ACC : TXT, valign: "middle" });
    txt(s, l, X + 2.0, y + 0.08, RW - 2.0, 0.75, { fontSize: 12, color: GREY, valign: "middle" });
  });
  hr(s, X, 2.15 + 3 * 0.9, RW);
});
add(1, () => {
  const s = content(1, "02  Mapped challenge", "The brief asks for seven decisions; NeuroRoute makes all of them per input", "The brief does not only ask which model to run. It lists seven decisions: which model, whether to retrieve, whether vision or audio is needed, whether to call a tool, whether another model should verify, how much budget to spend, and when to stop. NeuroRoute makes every one of them explicitly, per input, and records them in the pathway trace you will see in the demo.");
  const Dd = [
    ["D1", "Which model?", "12 pathways across small, medium and large tiers"],
    ["D2", "Retrieve?", "The estimator flags multi-hop cues and selects RAG pathways"],
    ["D3", "Vision or audio?", "Modality detection adds Gemma or Whisper nodes"],
    ["D4", "Use a tool?", "Calculator, units, dates and sandboxed Python math"],
    ["D5", "Verify?", "A risk score of 0.6 or more forces a verified pathway"],
    ["D6", "How much budget?", "A live cost model predicts latency and cost"],
    ["D7", "When to stop?", "Confidence target met, budget spent, or no gain left"],
  ];
  const y0 = 1.85, rh = 0.44;
  hr(s, L, y0, W);
  Dd.forEach(([id, q, a], i) => {
    const y = y0 + i * rh;
    txt(s, id, L, y, 0.6, rh, { fontSize: 12, bold: true, color: GREY, valign: "middle" });
    txt(s, q, L + 0.6, y, 2.4, rh, { fontSize: 13, bold: true, valign: "middle" });
    txt(s, a, L + 3.2, y, W - 3.2, rh, { fontSize: 12, color: GREY, valign: "middle" });
    hr(s, L, y + rh, W);
  });
});

// ======================================================================
// 03 SOLUTION OVERVIEW
// ======================================================================
add(2, () => {
  const s = content(2, SECS[2].kick, "The router plans a pathway, runs it, checks confidence, then escalates or stops", "This is the required architecture. An input, text, image or audio, goes to the complexity estimator, which predicts difficulty, risk and whether retrieval, a tool or another modality is needed. Graph generation scores the eligible pathways, mixing a rule-based prior with a LinUCB contextual bandit, filters by budget and emits a DAG. The async executor runs it with parallel branches. The confidence check combines self-consistency, cross-model agreement, tool agreement, the verifier verdict, retrieval grounding and more into a calibrated score. If it passes, we stop. If not and budget remains, we escalate to a pathway that fixes the weakest signal. Finally, the outcome feeds a reward of quality minus cost minus latency back into the policy. That is the self-optimizing loop.");
  const B = [
    ["Input", "text, image, audio"],
    ["Estimator", "difficulty, risk, tool and retrieval need"],
    ["Graph planner", "LinUCB, budget filter, DAG"],
    ["Executor", "async DAG, parallel nodes, cost tracked"],
    ["Confidence check", "six or more signals, calibrated"],
    ["Escalate or stop", "target met, budget spent, no gain"],
  ];
  const gap = 0.3, bw = (W - 5 * gap) / 6, y = 1.85, bh = 1.5;
  B.forEach(([h, b], i) => {
    const x = L + i * (bw + gap);
    s.addShape(S.rect, { x, y, w: bw, h: bh, fill: { type: "none" }, line: { color: LINE, width: 0.75 }, objectName: nm("stage") });
    txt(s, String(i + 1), x + 0.1, y + 0.1, 0.4, 0.2, { fontSize: 10, bold: true, color: GREY });
    txt(s, h, x + 0.1, y + 0.36, bw - 0.18, 0.4, { fontSize: 12, bold: true });
    txt(s, b, x + 0.1, y + 0.82, bw - 0.18, 0.62, { fontSize: 11, color: GREY });
    if (i < 5) s.addShape(S.line, { x: x + bw + 0.04, y: y + bh / 2, w: gap - 0.08, h: 0, line: { color: GREY, width: 0.75, endArrowType: "triangle" }, objectName: nm("arrow") });
  });
  // feedback loop from stage 6 back to stage 3, in the accent colour
  const cx6 = L + 5 * (bw + gap) + bw / 2, cx3 = L + 2 * (bw + gap) + bw / 2, yl = 3.7;
  const ln = { color: ACC, width: 1 };
  s.addShape(S.line, { x: cx6, y: y + bh, w: 0, h: yl - y - bh, line: ln, objectName: nm("loop") });
  s.addShape(S.line, { x: cx3, y: yl, w: cx6 - cx3, h: 0, line: ln, objectName: nm("loop") });
  s.addShape(S.line, { x: cx3, y: y + bh + 0.03, w: 0, h: yl - y - bh - 0.03, flipV: true, line: Object.assign({ endArrowType: "triangle" }, ln), objectName: nm("loop") });
  txt(s, "Reward = quality - cost - latency, fed back into the policy", cx3 + 0.15, yl + 0.06, cx6 - cx3 - 0.3, 0.22, { fontSize: 11, color: ACC });
  hr(s, L, 4.2, W);
  [["Confidence at target", "Return the answer and the trace."], ["Below target, budget left", "Escalate and re-plan."], ["Budget spent or no gain", "Stop with the best attempt."]].forEach(([a, b], i) => {
    const x = L + i * 3.0;
    txt(s, a, x, 4.35, 2.8, 0.25, { fontSize: 12, bold: true });
    txt(s, b, x, 4.62, 2.8, 0.25, { fontSize: 12, color: GREY });
  });
});
add(2, () => {
  const s = content(2, "03  Technologies", "A lean stack on free tiers and open tooling", "Everything runs on free or open tooling. Language models are open-weight models served by Groq's free tier, vision goes through OpenRouter's free tier, and speech uses Whisper on Groq. Embeddings are bge-small running in ONNX on the CPU through fastembed, with a FAISS flat index. The backend is FastAPI with server-sent events, the dashboard is React with Vite, TypeScript, Tailwind and React Flow, and it all ships as one Docker image. The router itself uses scikit-learn and NumPy. Full disclosure, with licences, is in docs slash THIRD underscore PARTY.");
  const G = [
    ["Models and inference", ["Groq free tier: ALLaM, gpt-oss, Qwen", "OpenRouter: Gemma vision", "Whisper large-v3-turbo", "Ollama local fallback"]],
    ["Retrieval and ML", ["bge-small-en-v1.5 via fastembed", "FAISS flat index", "scikit-learn, NumPy, joblib", "LinUCB bandit, logistic heads"]],
    ["Backend", ["Python 3.11, FastAPI, Uvicorn", "Async DAG executor, httpx", "Server-sent event streaming", "Pydantic contracts, Docker"]],
    ["Frontend and eval", ["React, Vite, TypeScript, Tailwind", "React Flow live pathway graph", "Recharts", "Benchmark harness, matplotlib"]],
  ];
  G.forEach(([h, items], i) => {
    const x = L + (i % 2) * 4.6, y = 1.85 + Math.floor(i / 2) * 1.6;
    hr(s, x, y, 4.2);
    txt(s, h, x, y + 0.1, 4.2, 0.28, { fontSize: 14, bold: true });
    txt(s, items.map((t, j) => ({ text: t, options: { breakLine: j < items.length - 1 } })), x, y + 0.45, 4.2, 1.0, { fontSize: 12, color: GREY, paraSpaceAfter: 2 });
  });
});
add(2, () => {
  const s = content(2, "03  What was built", "A working system with twelve pathways across five compute tiers", "What exists today: the adaptive engine with a real DAG planner and async executor, 12 pathway templates assembled from 11 components, a live dashboard with a pathway graph, confidence breakdown, budget controls, compare mode, a benchmark explorer and a router-brain view, a reproducible benchmark harness against fixed pipelines plus a trace-driven replay, and a training pipeline that fits the router, the estimator heads and the confidence calibrator. The tier ladder below shows how pathways escalate in capability and cost.");
  const T = [["12", "pathway templates", true], ["11", "components", false], [String(DONE.length), "pipelines benchmarked", false], ["4", "dashboard tabs", false]];
  T.forEach(([v, l, acc], i) => stat(s, L + i * 2.2, 1.85, 2.0, v, l, { size: 44, accent: acc, lh: 0.25 }));
  const tiers = [
    ["Tier 0", "direct_small, tool_small"],
    ["Tier 1", "direct_medium, rag_medium, vision_medium, tool_medium"],
    ["Tier 2", "direct_large, rag_large, tool_large"],
    ["Tier 3", "verified_large, vision_verified"],
    ["Tier 4", "ensemble_verified"],
  ];
  label(s, "Pathway ladder: more compute as tiers rise", L, 3.1, W);
  rowList(s, L, 3.38, W, 0.31, tiers, 1.2, { aOpts: { fontSize: 12 }, bOpts: { fontSize: 12, color: TXT } });
});

// ======================================================================
// 04 AI
// ======================================================================
add(3, () => {
  const s = content(3, SECS[3].kick, "Five AI techniques, each switched on by the router only when the input needs it", "The approach combines five techniques. Generative AI: open-weight LLMs at three tiers answer the question. Retrieval-augmented generation grounds multi-hop questions in a FAISS index. Agentic tool use means the system chooses a calculator, unit converter, date tool or sandboxed Python math, and then cross-checks against an LLM. Multimodal handling adds a vision model for images and Whisper for audio. And a contextual bandit, LinUCB, learns online which pathway to use, from the cost and quality of every request. Each AI-powered component has one job. The verifier is a different model family, to avoid a model marking its own homework.");
  txt(s, "Generative AI  /  Retrieval-augmented generation  /  Agentic tool use  /  Multimodal  /  Online learning", L, 1.8, W, 0.22, { fontSize: 11, color: GREY });
  const rows = [
    ["Complexity estimator", "NLP embeddings, logistic heads", "bge-small-en-v1.5"],
    ["Policy and planner", "Contextual bandit, online learning", "LinUCB with a rule prior"],
    ["Retriever", "Dense vector retrieval", "FAISS and bge-small"],
    ["Python math tool", "Program-aided reasoning", "LLM and sandbox"],
    ["Vision describe", "Multimodal LLM", "Gemma-4-31B"],
    ["Audio transcribe", "Speech recognition", "Whisper-large-v3-turbo"],
    ["Verifier judge", "LLM-as-judge, different family", "Qwen3.8-27B"],
    ["Confidence check", "Calibrated multi-signal scoring", "Logistic calibrator"],
  ];
  const tr = [[th("Component"), th("AI technique"), th("Model or method")]].concat(rows.map(([a, b, c]) => [td(a, { bold: true }), td(b, { color: GREY }), td(c)]));
  s.addTable(tr, tblOpts({ x: L, y: 2.1, w: W, colW: [2.7, 3.3, 2.8], rowH: 0.32, objectName: nm("table") }));
});

// ======================================================================
// 05 IMPACT & DEMO
// ======================================================================
function modeChart(s, x, y, w, h, title, valueFn, fmt) {
  label(s, title, x, y, w, { fontSize: 10 });
  const labels = DONE.map((m) => MODE_LABEL[m]);
  const values = DONE.map((m) => { const v = valueFn(ov(m)); return v == null ? 0 : v; });
  s.addChart(pres.charts.BAR, [{ name: title, labels, values }], Object.assign(chartBase(), {
    x, y: y + 0.22, w, h: h - 0.22, barDir: "col", chartColors: DONE.map((m) => (m === "adaptive" ? ACC : BAR)),
    dataLabelFormatCode: fmt, valAxisLabelFormatCode: fmt, objectName: nm("chart"),
  }));
}
add(4, () => {
  const s = content(4, SECS[4].kick, "Adaptive routing beats the always-large pipeline on accuracy; the cost win shows up in replay", "Two kinds of evidence. The left number is live: on the 63 paired held-out questions, the full NeuroRoute system, with verification and tools, beats the always-large pipeline on accuracy. It costs more per query there, because every high-risk question gets verified, and the charts below show that honestly. The middle and right numbers come from a trace-driven replay over recorded outcomes on all 100 test items: run as a cheap-first cascade, the same trained router matches the large model's accuracy at lower cost, or trades two points for a much larger saving.");
  const accTxt = H.acc == null ? null : (H.acc >= 0 ? "+" : MINUS) + Math.abs(H.acc).toFixed(1) + " pts";
  stat(s, L, 1.8, 3.4, accTxt, `accuracy vs fixed large, live paired n=${A ? A.n : "?"}, at higher cost`, { size: 54, accent: true, lh: 0.4, ls: 11 });
  const eq = RP && RP.eq ? MINUS + red(RP.fl.avg_cost_usd, RP.eq.overall.avg_cost_usd).toFixed(0) + "%" : null;
  const lo = RP && RP.lo ? MINUS + red(RP.fl.avg_cost_usd, RP.lo.overall.avg_cost_usd).toFixed(0) + "%" : null;
  const loAcc = RP && RP.lo ? (100 * (RP.lo.overall.accuracy - RP.fl.accuracy)).toFixed(0) : "?";
  stat(s, 4.4, 1.8, 2.3, eq, `cost at equal accuracy, replay n=${RP ? RP.n : "?"}`, { size: 44, lh: 0.4, ls: 11 });
  stat(s, 6.9, 1.8, 2.5, lo, `cost for ${MINUS}${Math.abs(loAcc)} pts accuracy, replay${RP && RP.lo ? ", threshold " + RP.lo.threshold.toFixed(2) : ""}`, { size: 44, lh: 0.4, ls: 11 });
  hr(s, L, 3.2, W);
  modeChart(s, L, 3.32, 4.2, 1.75, "Accuracy (%)", (o) => Math.round(1000 * o.accuracy) / 10, '0"%"');
  modeChart(s, 5.2, 3.32, 4.2, 1.75, "Average cost per 1,000 queries ($)", (o) => Math.round(o.avg_cost_usd * 1e6) / 1e3, '"$"0.00');
});
add(4, () => {
  const s = content(4, "05  Benchmark evidence", "Where each pipeline lands on accuracy and cost, and how the replay trades them", "These figures come from the benchmark harness on the held-out test split. The left chart is the Pareto view of accuracy against cost: the goal is to sit up and to the left of the fixed pipelines. The right chart is the replay cost and accuracy frontier as the confidence threshold is swept. We also generate accuracy by category, accuracy against latency and a latency box plot, which are in the repo and the dashboard.");
  const w = 4.25, h = w * 9 / 16, h2 = h;
  picture(s, path.join(__dirname, "assets", "dark_accuracy_vs_cost.png"), L, 1.9, w, h, "Figure pending: accuracy_vs_cost.png");
  picture(s, path.join(__dirname, "assets", "dark_replay_frontier.png"), R - w, 1.9, w, h2, "Figure pending: replay_frontier.png");
  txt(s, "Accuracy against cost: up and to the left is better", L, 1.9 + h + 0.12, w, 0.4, { fontSize: 11, color: GREY });
  txt(s, "Replay frontier: the confidence threshold swept", R - w, 1.9 + h2 + 0.12, w, 0.4, { fontSize: 11, color: GREY });
});
add(4, () => {
  const s = content(4, "05  Differentiators", "One graph per input, learned online", "Four things set this apart. First, it designs a graph per input instead of picking one model from a list. Second, it is self-optimizing: a bandit learns from the cost and quality feedback of every request. Third, it is budget-aware and stops early, so it does not burn compute on easy questions or loop forever on hard ones. Fourth, every decision and every dollar is visible: a full trace with per-node latency, tokens and cost.");
  rowList(s, L, 1.9, W, 0.74, [
    ["Designs a graph, not a model pick", "Models, retrieval, tools and verifiers are composed per input as a parallel DAG."],
    ["Learns from its own outcomes", "LinUCB updates online from reward = quality - cost - latency."],
    ["Stops early on a budget", "It stops at calibrated confidence, when the budget is spent, or when no more capable path exists."],
    ["Shows its work", "Per-node latency, tokens and cost, plus a confidence breakdown, for every answer."],
  ], 3.3, { aOpts: { fontSize: 14 }, bOpts: { fontSize: 13 } });
});
add(4, () => {
  const s = content(4, "05  Demo flow", "Seven demo steps through the dashboard", "The demo walks through seven moves. One: an easy query, which should take the small model only. Two: a math word problem, which routes to the program-aided tool. Three: a multi-hop question, which uses RAG. Four: a medical dosage question, which is high risk and goes through a verified pathway, shown on the right. Five: switch on compare mode to run the same query through a fixed pipeline side by side. Six: open the benchmark tab. Seven: open the router-brain tab to see what the bandit has learned.");
  const steps = [
    ["Easy query", "small model, no extras"], ["Math word problem", "routes to a tool"], ["Multi-hop question", "retrieval (RAG)"],
    ["Medical question", "verified pathway"], ["Compare mode", "fixed vs NeuroRoute"], ["Benchmark tab", "accuracy, cost, latency"], ["Router-brain tab", "what the bandit learned"],
  ];
  const y0 = 1.85, rh = 0.43;
  hr(s, L, y0, 4.3);
  steps.forEach(([a, b], i) => {
    const y = y0 + i * rh;
    txt(s, String(i + 1), L, y, 0.3, rh, { fontSize: 12, bold: true, color: i === 3 ? ACC : GREY, valign: "middle" });
    txt(s, [{ text: a, options: { bold: true, color: TXT, breakLine: false } }, { text: "   " + b, options: { color: GREY } }], L + 0.35, y, 3.95, rh, { fontSize: 12, valign: "middle" });
    hr(s, L, y + rh, 4.3);
  });
  const w = 3.9, h = w * 1010 / 1440;
  picture(s, ASSET("playground_medical"), R - w, 1.85, w, h, "Screenshot missing: playground_medical");
  txt(s, "High-risk medical query: verified_large pathway, confidence 0.95", R - w, 1.85 + h + 0.1, w, 0.4, { fontSize: 11, color: GREY });
});
add(4, () => {
  const s = content(4, "05  Demo screens", "Tool use, the benchmark tab and the router's brain", "Here are the other views. On the left, the math word problem routed to the tool pathway, with a program-aided Python node running in parallel with a large model and an aggregator choosing the answer. In the middle, the benchmark tab, which explores accuracy, cost and latency per pipeline. On the right, the router-brain tab, which shows what the bandit has learned about each pathway.");
  [["playground_math", "Math: tool pathway, confidence 0.92"], ["tab_benchmark", "Benchmark tab"], ["tab_router", "Router-brain tab"]].forEach(([k, cap], i) => {
    const w = 2.8, x = L + i * 3.0, h = 1.95;
    const ok = SCREENS[k] && SCREENS[k].ok;
    picture(s, ok ? ASSET(k) : null, x, 1.85, w, h, "Screenshot pending: " + k + ".png", 1);
    txt(s, cap, x, 1.85 + h + 0.1, w, 0.25, { fontSize: 11, color: GREY });
  });
  hr(s, L, 4.3, W);
  label(s, "Request flow", L, 4.42, 3);
  txt(s, "Query  /  Estimate  /  Plan  /  Execute  /  Confidence  /  Answer and trace", L, 4.68, W, 0.25, { fontSize: 13 });
});
// links
add(4, () => {
  const s = content(4, "05  Links", "Code, demo video and live demo", "Where to find the project. The repository holds the code, the benchmark harness and the results files. A link to the demo video and to a live demo will appear here once they are published; until then those rows read link to be added.");
  const rows = [["Repository", "Source code and results", LINKS.repo], ["Video", "Demo walkthrough", LINKS.video], ["Live demo", "Try the dashboard", LINKS.demo]];
  const y0 = 1.9, rh = 0.8;
  hr(s, L, y0, W);
  rows.forEach(([name, sub, url], i) => {
    const y = y0 + i * rh;
    label(s, name, L, y, 1.8, { valign: "middle", h: rh });
    txt(s, sub, L + 1.8, y, 3.0, rh, { fontSize: 14, bold: true, valign: "middle" });
    if (url) linkText(s, url.replace(/^https?:\/\//, ""), 5.4, y, R - 5.4, rh, { url, tooltip: "Open " + name }, { fontSize: 13, color: ACC, align: "right", valign: "middle" });
    else txt(s, "Link to be added", 5.4, y, R - 5.4, rh, { fontSize: 13, color: GREY, align: "right", valign: "middle" });
    hr(s, L, y + rh, W);
  });
});

// ======================================================================
// AI-TRACK CHECKLIST
// ======================================================================
add(5, () => {
  const s = content(5, "AI checklist  /  Models and hardware", "Open-weight models on free tiers, with no GPU and no LLM fine-tuning", "This is the model inventory. Small is ALLaM-2-7B, medium is gpt-oss-20b, large is gpt-oss-120b and the verifier is Qwen3.8-27B, all on Groq's free tier. Vision is Gemma-4-31B through OpenRouter's free tier. Speech to text is Whisper-large-v3-turbo on Groq. Embeddings are bge-small-en-v1.5, run locally. For hardware: no GPU. The development machine is CPU-only with 16 GB of RAM. LLM inference happens on Groq's LPU cloud, and embeddings and FAISS run on the CPU. We did no LLM fine-tuning.");
  const rows = [
    ["Small LLM", "ALLaM-2-7B", "Groq (free tier)"],
    ["Medium LLM", "gpt-oss-20b", "Groq (free tier)"],
    ["Large LLM", "gpt-oss-120b", "Groq (free tier)"],
    ["Verifier", "Qwen3.8-27B", "Groq (free tier)"],
    ["Vision", "Gemma-4-31B", "OpenRouter (free)"],
    ["Speech to text", "Whisper-large-v3-turbo", "Groq"],
    ["Embeddings", "bge-small-en-v1.5", "Local, fastembed (ONNX)"],
  ];
  const tr = [[th("Role"), th("Model"), th("Provider")]].concat(rows.map(([a, b, c]) => [td(a, { color: GREY }), td(b, { bold: true }), td(c)]));
  s.addTable(tr, tblOpts({ x: L, y: 1.8, w: W, colW: [2.4, 3.4, 3.0], rowH: 0.29, objectName: nm("table") }));
  hr(s, L, 4.4, W);
  [["GPU", "None"], ["Dev machine", "CPU only, 16 GB RAM"], ["LLM inference", "Groq LPU cloud"], ["Embeddings", "CPU, with FAISS"]].forEach(([k, v], i) => {
    const x = L + i * 2.25;
    label(s, k, x, 4.5, 2.1, { fontSize: 9 });
    txt(s, v, x, 4.74, 2.15, 0.25, { fontSize: 12, bold: true, valign: "middle" });
  });
});
add(5, () => {
  const t = TRAIN || {};
  const s = content(5, "AI checklist  /  Datasets and training", "Four datasets, a 40/60 split, and three small models trained", "Datasets: GSM8K for math word problems, MMLU for general and high-stakes multiple choice, HotpotQA for multi-hop questions and as the retrieval corpus, and a hand-written set of simple queries. The split is 40 percent train, 60 percent test, and every reported number is from the test side. We did not fine-tune any LLM. We trained three small things: the LinUCB router, the logistic heads of the complexity estimator, and the confidence calibrator. Training works by running several pathways per training item, grading them against ground truth, and fitting from that. The numbers on the right are measured training figures from our training summary file.");
  label(s, "Datasets", L, 1.85, 4.2);
  rowList(s, L, 2.15, 4.2, 0.5, [["GSM8K", "math word problems"], ["MMLU", "general and high-risk multiple choice"], ["HotpotQA", "multi-hop questions and RAG corpus"], ["Simple set", "hand-written easy queries"]], 1.2, { aOpts: { fontSize: 13 }, bOpts: { fontSize: 12 } });
  txt(s, "Split: 40% train, 60% test. All results are on the test side.", L, 4.4, 4.2, 0.45, { fontSize: 12, color: TXT });
  vr(s, 5.0, 1.85, 3.15);
  const X = 5.4, RW = R - X;
  label(s, "No LLM fine-tuning. Trained here", X, 1.85, RW);
  txt(s, ["LinUCB router (per-pathway ridge models)", "Estimator logistic heads (difficulty, retrieval)", "Confidence calibrator (logistic)"].map((a, i) => ({ text: a, options: { breakLine: i < 2 } })), X, 2.15, RW, 0.8, { fontSize: 12, paraSpaceAfter: 3 });
  hr(s, X, 3.1, RW);
  [[num(t.train_items), "training items", false], [num(t.pathway_runs), "pathway runs", true], [secs(t.exploration_seconds), "exploration time", false], [secs(t.fit_seconds), "model fitting time", false]].forEach(([v, l, acc], i) => {
    const x = X + (i % 2) * 2.1, y = 3.25 + Math.floor(i / 2) * 0.85;
    stat(s, x, y, 2.0, v === PENDING ? null : v, l, { size: 28, accent: acc, lh: 0.22, ls: 11 });
  });
});
add(5, () => {
  const s = content(5, "AI checklist  /  Embeddings and pipelines", "Local embeddings with a FAISS index, and three pipelines built on top", "Embedding details: bge-small-en-v1.5, 384 dimensions, run on CPU through ONNX, with a FAISS flat inner-product index. The corpus is HotpotQA distractor paragraphs, with the passage count and build time read from our index metadata file. Below are the three pipelines. RAG: embed the query, retrieve the top four passages, answer with a medium or large model, then check how well the answer is grounded. Agent: the estimator picks a tool, which runs deterministically or as sandboxed Python, and an LLM cross-checks it. Multimodal: images are described by Gemma, audio is transcribed by Whisper, and the result enters any pathway.");
  const em = (META.embed_model || "bge-small-en-v1.5").replace("BAAI/", "");
  const tiles = [[em.split("-en")[0], "embedding model" , 22], [META.dim ? META.dim + "-d" : null, "dimension", 22], ["IndexFlatIP", "FAISS index type", 18], [num(META.n_passages), "passages indexed", 22], [META.build_seconds != null ? secs(META.build_seconds) : null, "index build time", 22]];
  tiles.forEach(([v, l, size], i) => stat(s, L + i * 1.8, 1.85, 1.7, v === PENDING ? null : v, l, { size, accent: i === 3, lh: 0.22, ls: 11 }));
  hr(s, L, 2.85, W);
  [
    ["RAG", ["Query", "Embed (CPU)", "FAISS top 4", "Medium or large LLM", "Grounding check"]],
    ["Agent", ["Estimator tool hint", "Calculator, units, dates", "Python sandbox", "LLM cross-check", "Aggregator"]],
    ["Multimodal", ["Image or audio", "Gemma or Whisper", "Text for the plan", "Any pathway", "Answer"]],
  ].forEach(([h, ch], r) => {
    const y = 3.05 + r * 0.66, bh = 0.5;
    txt(s, h, L, y, 1.3, bh, { fontSize: 13, bold: true, valign: "middle" });
    ch.forEach((t, i) => {
      const bw = 1.3, g = 0.22, x = 2.02 + i * (bw + g);
      s.addText(t, { shape: S.rect, x, y, w: bw, h: bh, fill: { type: "none" }, line: { color: LINE, width: 0.75 }, color: TXT, fontSize: 10.5, fontFace: FONT, align: "left", valign: "middle", margin: 6, objectName: nm("step") });
      if (i < ch.length - 1) s.addShape(S.line, { x: x + bw + 0.03, y: y + bh / 2, w: g - 0.06, h: 0, line: { color: GREY, width: 0.75, endArrowType: "triangle" }, objectName: nm("arrow") });
    });
  });
});
add(5, () => {
  const sc = Array.isArray(SCEN) ? SCEN : [];
  const labels = sc.length ? sc.map((r) => r.name) : ["Easy", "Moderate", "High-risk"];
  const s = content(5, "AI checklist  /  Tokens and latency", "Token use and latency, measured on real traces and the test split", "Token usage for representative scenarios, easy, moderate (retrieval and math) and high-risk, taken from real traces: the pathway each took, tokens in and out, end-to-end latency, cost and final confidence. Underneath, the end-to-end latency per pipeline on the test split: p50 and p95 in milliseconds. Cells marked pending will fill in when the final runs are saved, because this deck reads straight from the results files.");
  const P = (t) => td(t, { color: GREY, italic: true });
  const rows = [[th("Scenario"), th("Pathway"), th("Tokens in"), th("Tokens out"), th("Total"), th("Latency"), th("Cost"), th("Conf.")]];
  labels.forEach((lab, i) => {
    const r = sc[i];
    if (!r) { rows.push([td(lab, { bold: true })].concat(Array(7).fill(0).map(() => P(PENDING)))); return; }
    rows.push([td(lab), td((r.pathways || []).join(" > "), { fontSize: 10, color: GREY }), td(num(r.tokens_in)), td(num(r.tokens_out)), td(num(r.total_tokens)), td(ms(r.latency_ms)), td(usd(r.cost_usd, 6)), td(r.confidence == null ? PENDING : Number(r.confidence).toFixed(2))]);
  });
  s.addTable(rows, tblOpts({ x: L, y: 1.8, w: W, colW: [2.2, 2.0, 0.8, 0.85, 0.7, 0.8, 0.85, 0.6], rowH: [0.4, 0.36, 0.36, 0.36, 0.36], fontSize: 10.5, objectName: nm("table") }));
  label(s, "End-to-end latency by pipeline, test split", L, 3.78, W);
  const hdr = [th("Pipeline")].concat(DONE.map((m) => th(MODE_LABEL[m], { align: "right" })));
  const row = (name, key) => [td(name, { color: GREY })].concat(DONE.map((m) => td(ms(ov(m)[key]), { align: "right", bold: m === "adaptive", color: m === "adaptive" ? ACC : TXT })));
  s.addTable([hdr, row("p50", "p50_latency_ms"), row("p95", "p95_latency_ms")], tblOpts({ x: L, y: 4.02, w: W, colW: [1.6].concat(DONE.map(() => (W - 1.6) / DONE.length)), rowH: 0.29, fontSize: 12, objectName: nm("table") }));
});

// ---------- plan -> numbers -> build ----------
PLAN.forEach((p, i) => { if (SLIDE_OF[p.sec] == null) SLIDE_OF[p.sec] = i + 1; if (p.agenda) AGENDA_NO = i + 1; });
(async () => {
  let last = -1;
  PLAN.forEach((p) => {
    if (p.sec !== last) { pres.addSection({ title: SECS[p.sec].title }); last = p.sec; }
    p.fn();
  });
  await pres.writeFile({ fileName: OUT });
  await applyTheme(OUT, THEME);
  const src = await JSZip.loadAsync(fs.readFileSync(OUT));
  // rebuild the zip without directory entries and strip run-level link styling (underline, broken
  // rIdundefined refs); the shape-level slide jumps / URLs stay
  const zip = new JSZip();
  for (const k of Object.keys(src.files)) {
    if (src.files[k].dir) continue;
    let data = await src.file(k).async("nodebuffer");
    if (/^ppt\/slides\/slide\d+\.xml$/.test(k)) {
      data = Buffer.from(data.toString("utf8")
        .replace(/<a:hlinkClick[^>]*>\s*<a:extLst>[\s\S]*?<\/a:extLst>\s*<\/a:hlinkClick>/g, "")
        .replace(/<a:hlinkClick r:id="rIdundefined"[^>]*?(\/>|>[\s\S]*?<\/a:hlinkClick>)/g, "")
        .replace(/ u="sng"/g, ""), "utf8");
    }
    zip.file(k, data, { createFolders: false });
  }
  fs.writeFileSync(OUT, await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }));
  const missing = [];
  MODE_ORDER.forEach((m) => { if (!ov(m)) missing.push("mode:" + m); });
  if (!TRAIN) missing.push("training_summary.json");
  if (!Array.isArray(SCEN)) missing.push("scenarios.json");
  ["accuracy_vs_cost", "replay_frontier"].forEach((f) => { if (!fs.existsSync(FIG(f + ".png"))) missing.push("figure:" + f); });
  Object.keys(SCREENS).forEach((k) => { if (!SCREENS[k].ok) missing.push("screenshot:" + k); });
  console.log("Wrote " + OUT + "  (" + n + " shapes, " + PLAN.length + " slides; section starts " + SLIDE_OF.join(",") + "; agenda " + AGENDA_NO + ")");
  console.log("Pending at build time: " + (missing.join(", ") || "nothing"));
})();
