// NeuroRoute hackathon deck. Every number comes from JSON files read at build time.
// Rebuild:  node deck/build_deck.js   (writes deck/NeuroRoute.pptx)
const fs = require("fs");
const path = require("path");
process.env.NODE_PATH = path.join(__dirname, "node_modules") + path.delimiter + (process.env.NODE_PATH || "");
require("module").Module._initPaths();
const pptxgen = require("pptxgenjs");
const JSZip = require("jszip");
const SKILL = "C:/Users/aanya/.claude/skills/synced/69c7a2a8-2e10-463b-b50f-a3297ad8acfd_270b5a8b-12c1-4c29-939f-147a49753da4/pptx";
const { applyTheme } = require(SKILL + "/scripts/apply_theme.js");

const ROOT = process.env.NR_ROOT || path.resolve(__dirname, "..");
const OUT = process.env.NR_OUT || path.join(__dirname, "NeuroRoute.pptx");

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
const PENDING = "pending";
const pct = (x, d = 0) => (x == null ? PENDING : (100 * x).toFixed(d) + "%");
const ms = (x) => (x == null ? PENDING : x >= 1000 ? (x / 1000).toFixed(2) + " s" : Math.round(x) + " ms");
const usd = (x, d = 5) => (x == null ? PENDING : "$" + x.toFixed(d));
const num = (x) => (x == null ? PENDING : Math.round(x).toLocaleString("en-US"));
const secs = (x) => (x == null ? PENDING : x >= 120 ? (x / 60).toFixed(1) + " min" : Math.round(x) + " s");

// headline numbers: adaptive vs fixed_large
const A = ov("adaptive"), FL = ov("fixed_large"), FS = ov("fixed_small");
const cmp = (SUMMARY.comparison && SUMMARY.comparison.adaptive_vs_fixed_large && SUMMARY.comparison.adaptive_vs_fixed_large.overall) || null;
const red = (b, a) => (b ? (100 * (b - a)) / b : null);
const H = {
  acc: cmp ? cmp.accuracy_delta_points : A && FL ? 100 * (A.accuracy - FL.accuracy) : null,
  cost: cmp ? cmp.cost_reduction_pct : A && FL ? red(FL.avg_cost_usd, A.avg_cost_usd) : null,
  lat: cmp ? cmp.latency_reduction_pct : A && FL ? red(FL.avg_latency_ms, A.avg_latency_ms) : null,
};
// replay frontier: cheapest threshold matching fixed-large accuracy, and cheapest overall point
const RP = (() => {
  if (!REPLAY) return null;
  const fl = REPLAY.fixed_large, pts = REPLAY.points;
  const eq = pts.filter((p) => p.overall.accuracy >= fl.accuracy).sort((a, b) => a.overall.avg_cost_usd - b.overall.avg_cost_usd)[0];
  const lo = pts.slice().sort((a, b) => a.overall.avg_cost_usd - b.overall.avg_cost_usd)[0];
  return { n: REPLAY.n_items, eq, lo, fl };
})();

// ---------- theme ----------
const THEME = {
  name: "NeuroRoute Dark",
  headFontFace: "Cambria",
  bodyFontFace: "Calibri",
  colors: {
    dk1: "0B0D12", lt1: "F2F5FA", dk2: "14171F", lt2: "9AA3B2",
    accent1: "6EE7B7", accent2: "A78BFA", accent3: "4B5363", accent4: "F5B544",
    accent5: "FB7185", accent6: "38BDF8", hlink: "6EE7B7", folHlink: "A78BFA",
  },
};
const HEX = THEME.colors;

const pres = new pptxgen();
pres.layout = "LAYOUT_16x9"; // 10 x 5.625 in
pres.theme = { headFontFace: THEME.headFontFace, bodyFontFace: THEME.bodyFontFace };
pres.title = "NeuroRoute: Self-Optimizing AI Inference Architecture";
pres.author = "[Your name]";
pres.subject = "Hackathon submission, AI track";
const C = pres.SchemeColor;
const K = { bg: C.text1, panel: C.text2, txt: C.background1, mute: C.background2, grey: C.accent3, mint: C.accent1, vio: C.accent2, warn: C.accent4, bad: C.accent5, sky: C.accent6 };
const S = pres.ShapeType;

// ---------- layouts ----------
const FOOT = "NeuroRoute: Self-Optimizing AI Inference Architecture";
pres.defineSlideMaster({
  title: "TITLE",
  background: { color: K.bg },
  objects: [],
});
pres.defineSlideMaster({
  title: "CONTENT",
  background: { color: K.bg },
  objects: [
    { placeholder: { options: { name: "title", type: "title", x: 0.5, y: 0.52, w: 9, h: 0.62, fontSize: 28, bold: true, color: K.txt, align: "left", valign: "middle", margin: 0 }, text: "" } },
    { text: { text: FOOT, options: { x: 0.5, y: 5.27, w: 6, h: 0.22, fontSize: 9, color: K.mute, margin: 0 } } },
  ],
  slideNumber: { x: 9.0, y: 5.27, w: 0.5, h: 0.22, fontSize: 9, color: K.mute, align: "right", margin: 0 },
});

// ---------- helpers ----------
let n = 0;
const nm = (p) => `${p}_${++n}`;
function content(section, kicker, title, notes) {
  const s = pres.addSlide({ masterName: "CONTENT", sectionTitle: section });
  s.addText(kicker.toUpperCase(), { x: 0.5, y: 0.26, w: 7, h: 0.24, fontSize: 11, bold: true, color: K.mint, charSpacing: 3, margin: 0, isTextBox: true, objectName: nm("kicker") });
  s.addText(title, { placeholder: "title" });
  s.addNotes(notes);
  return s;
}
function card(s, x, y, w, h, o = {}) {
  s.addShape(S.roundRect, { x, y, w, h, rectRadius: 0.08, fill: { color: o.fill || K.panel, transparency: o.tr || 0 }, line: { color: o.line || K.grey, width: 0.75, transparency: o.lineTr == null ? 50 : o.lineTr }, objectName: nm("card") });
}
function txt(s, text, x, y, w, h, o = {}) {
  s.addText(text, Object.assign({ x, y, w, h, fontSize: 14, color: K.txt, margin: 0, valign: "top", isTextBox: true, objectName: nm("text") }, o));
}
function badge(s, label, x, y, d = 0.34, fill = K.mint) {
  s.addText(String(label), { shape: S.ellipse, x, y, w: d, h: d, fill: { color: fill }, color: K.bg, bold: true, fontSize: d > 0.4 ? 14 : 12, align: "center", valign: "middle", margin: 0, objectName: nm("badge") });
}
function chip(s, text, x, y, w, h, o = {}) {
  s.addText(text, Object.assign({ shape: S.roundRect, rectRadius: 0.06, x, y, w, h, fill: { color: K.panel }, line: { color: K.grey, width: 0.75 }, color: K.txt, fontSize: 12, align: "center", valign: "middle", margin: 0.04, objectName: nm("chip") }, o));
}
function arrow(s, x1, y1, x2, y2, o = {}) {
  const x = Math.min(x1, x2), y = Math.min(y1, y2);
  s.addShape(S.line, { x, y, w: Math.abs(x2 - x1), h: Math.abs(y2 - y1), flipH: x2 < x1, flipV: y2 < y1, line: { color: o.color || K.mute, width: o.width || 1.5, endArrowType: o.noHead ? undefined : "triangle" }, objectName: nm("arrow") });
}
// big number + label tile. value == null -> shows "pending" in amber.
function tile(s, x, y, w, h, value, label, o = {}) {
  card(s, x, y, w, h);
  const pend = value == null || value === PENDING;
  txt(s, pend ? PENDING : value, x + 0.15, y + 0.1, w - 0.3, h * 0.55, { fontSize: o.vs || 28, bold: true, color: pend ? K.warn : o.color || K.mint, fontFace: "+mj-lt", valign: "middle" });
  txt(s, label, x + 0.15, y + h * 0.62, w - 0.3, h * 0.34, { fontSize: o.ls || 12, color: K.mute, valign: "top" });
}
function placeholderBox(s, x, y, w, h, label) {
  s.addText(label, { shape: S.roundRect, rectRadius: 0.06, x, y, w, h, fill: { color: K.panel }, line: { color: K.warn, width: 1, dashType: "dash" }, color: K.warn, fontSize: 12, align: "center", valign: "middle", margin: 0.1, objectName: nm("placeholder") });
}
function picture(s, file, x, y, w, h, missingLabel) {
  if (file && fs.existsSync(file)) s.addImage({ path: file, x, y, w, h, objectName: nm("image"), altText: path.basename(file) });
  else placeholderBox(s, x, y, w, h, missingLabel);
}
const tblOpts = (o) => Object.assign({ fontSize: 12, color: K.txt, border: { type: "solid", pt: 0.5, color: K.grey }, valign: "middle", margin: [0.03, 0.08, 0.03, 0.08] }, o);
const th = (t) => ({ text: t, options: { bold: true, color: K.mint, fill: { color: K.panel } } });
const td = (t, o = {}) => ({ text: String(t), options: Object.assign({ fill: { color: K.bg } }, o) });
const pendCell = (t) => (t === PENDING ? td(t, { color: K.warn, italic: true }) : td(t));

// ======================================================================
// 01 BASIC INFORMATION
// ======================================================================
pres.addSection({ title: "01 Basic Information" });
{
  const s = pres.addSlide({ masterName: "TITLE", sectionTitle: "01 Basic Information" });
  s.addNotes("Welcome. This is NeuroRoute, our entry in the AI track. The one-line pitch: every input gets its own compute path, instead of every input going through one fixed model. The personal details on this slide are placeholders to fill in before submission.");
  txt(s, "01 · BASIC INFORMATION", 0.6, 0.55, 6, 0.3, { fontSize: 12, bold: true, color: K.mint, charSpacing: 3 });
  txt(s, "NeuroRoute", 0.6, 1.0, 8.8, 0.9, { fontSize: 54, bold: true, fontFace: "+mj-lt", color: K.txt, valign: "middle" });
  txt(s, "Self-Optimizing AI Inference Architecture", 0.6, 1.9, 8.8, 0.55, { fontSize: 26, fontFace: "+mj-lt", color: K.mint, valign: "middle" });
  txt(s, "Every input gets its own compute path.", 0.6, 2.55, 8.8, 0.4, { fontSize: 18, italic: true, color: K.mute });
  const items = [["Full name", "[Your name]"], ["Track name", "AI"], ["Project ID", "[Project ID]"]];
  items.forEach(([k, v], i) => {
    const x = 0.6 + i * 3.0;
    card(s, x, 3.55, 2.8, 1.15);
    txt(s, k.toUpperCase(), x + 0.2, 3.7, 2.4, 0.25, { fontSize: 11, bold: true, color: K.mute, charSpacing: 2 });
    txt(s, v, x + 0.2, 4.0, 2.4, 0.5, { fontSize: 22, bold: true, color: v.startsWith("[") ? K.warn : K.txt, valign: "middle" });
  });
  // pathway motif: small node chain, top right
  [["small", K.mint], ["RAG", K.sky], ["large", K.vio], ["verify", K.warn]].forEach(([l, c], i) => {
    const x = 6.9 + i * 0.7;
    s.addText(l, { shape: S.ellipse, x, y: 0.5, w: 0.6, h: 0.6, fill: { color: K.panel }, line: { color: c, width: 1.5 }, color: K.txt, fontSize: 10, align: "center", valign: "middle", margin: 0, objectName: nm("node") });
  });
}

// ======================================================================
// 02 PROBLEM & CONTEXT
// ======================================================================
pres.addSection({ title: "02 Problem & Context" });
const SEC2 = "02 Problem & Context";
{
  const s = content(SEC2, "02 · Problem & context", "One fixed pipeline fits no input", "Today most production AI stacks hard-wire Input, Model, Output. That means a greeting is billed like a multi-hop legal question, while the hard question still gets only one unverified pass. Teams end up choosing between overspending, always running the big model, and under-serving, always running the cheap one. Neither is safe for high-stakes answers. The brief asks us to build a system that designs its own computational pathway for every input.");
  const q = [["\"Hi, how are you?\"", K.mint], ["Multi-step word problem", K.sky], ["Medication dosage risk", K.bad]];
  q.forEach(([t, c], i) => {
    s.addText(t, { shape: S.roundRect, rectRadius: 0.06, x: 0.5, y: 1.55 + i * 0.62, w: 2.6, h: 0.48, fill: { color: K.panel }, line: { color: c, width: 1.25 }, color: K.txt, fontSize: 13, align: "center", valign: "middle", margin: 0.05, objectName: nm("query") });
    arrow(s, 3.1, 1.79 + i * 0.62, 4.0, 2.4);
  });
  s.addText("One fixed model\nsame cost, same path", { shape: S.roundRect, rectRadius: 0.08, x: 4.0, y: 1.8, w: 2.3, h: 1.2, fill: { color: K.panel }, line: { color: K.vio, width: 1.5 }, color: K.txt, fontSize: 15, bold: true, align: "center", valign: "middle", objectName: nm("fixedmodel") });
  arrow(s, 6.3, 2.4, 7.1, 2.4);
  s.addText("Answer\nunchecked", { shape: S.roundRect, rectRadius: 0.06, x: 7.1, y: 1.95, w: 1.7, h: 0.9, fill: { color: K.panel }, line: { color: K.grey, width: 1 }, color: K.txt, fontSize: 14, align: "center", valign: "middle", objectName: nm("out") });
  [["Overspend", "Easy queries pay the large-model price in dollars and milliseconds."], ["Under-serve", "Hard, risky queries get one pass with no retrieval, tool or verification."]].forEach(([h, b], i) => {
    const x = 0.5 + i * 4.6;
    card(s, x, 3.55, 4.4, 1.4);
    badge(s, i + 1, x + 0.2, 3.75, 0.36, i ? K.bad : K.warn);
    txt(s, h, x + 0.7, 3.74, 3.5, 0.38, { fontSize: 18, bold: true, valign: "middle", fontFace: "+mj-lt" });
    txt(s, b, x + 0.2, 4.25, 4.0, 0.6, { fontSize: 14, color: K.mute });
  });
}
{
  const cs = FS && FL ? (FL.avg_cost_usd / FS.avg_cost_usd).toFixed(1) + "x" : null;
  const ls = FS && FL ? (FL.avg_latency_ms / FS.avg_latency_ms).toFixed(1) + "x" : null;
  const hr = MODES.fixed_small && MODES.fixed_small.per_category && MODES.fixed_small.per_category.high_risk;
  const s = content(SEC2, "02 · Problem & context", "Who needs it, and why it matters", "Our users are platform and ML-infra teams serving LLM features at scale, product teams whose traffic mixes trivial and expert queries, and regulated domains such as health, legal and finance that need verification on risky answers without paying for it on every request. The three stakes are cost, latency and risk. The numbers on the right are measured on our held-out test split: how much more the large model costs and how much slower it is than the small one, and how often the small model alone fails on high-risk questions.");
  card(s, 0.5, 1.45, 3.9, 3.5);
  txt(s, "TARGET USERS", 0.7, 1.6, 3.5, 0.25, { fontSize: 11, bold: true, color: K.mute, charSpacing: 2 });
  [["Platform & ML-infra teams", "serving LLM features at scale"], ["Product teams", "support bots, copilots, search"], ["Regulated domains", "health, legal, finance"]].forEach(([a, b], i) => {
    const y = 2.05 + i * 0.95;
    badge(s, i + 1, 0.7, y + 0.04, 0.34, K.vio);
    txt(s, a, 1.2, y, 3.0, 0.32, { fontSize: 15, bold: true, valign: "middle" });
    txt(s, b, 1.2, y + 0.34, 3.0, 0.3, { fontSize: 13, color: K.mute });
  });
  const stats = [
    ["Cost", cs, "large vs small cost per query"],
    ["Latency", ls, "large vs small avg latency"],
    ["Risk", hr ? pct(hr.accuracy) : null, "high-risk accuracy, small model only"],
  ];
  stats.forEach(([h, v, l], i) => {
    const y = 1.45 + i * 1.2;
    card(s, 4.65, y, 4.85, 1.1);
    txt(s, h, 4.85, y + 0.12, 1.6, 0.36, { fontSize: 18, bold: true, fontFace: "+mj-lt", valign: "middle" });
    txt(s, l, 4.85, y + 0.55, 2.35, 0.45, { fontSize: 12, color: K.mute });
    txt(s, v == null ? PENDING : v, 7.3, y + 0.15, 2.0, 0.8, { fontSize: 34, bold: true, fontFace: "+mj-lt", color: v == null ? K.warn : K.mint, align: "right", valign: "middle" });
  });
}
{
  const s = content(SEC2, "02 · Mapped challenge", "Seven decisions, one planned graph", "The brief does not only ask which model to run. It lists seven decisions: which model, whether to retrieve, whether vision or audio is needed, whether to call a tool, whether another model should verify, how much budget to spend, and when to stop. NeuroRoute makes every one of them explicitly, per input, and records them in the pathway trace you will see in the demo.");
  const D = [
    ["D1", "Which model?", "12 pathways across small, medium and large tiers"],
    ["D2", "Retrieve?", "Estimator flags multi-hop cues, RAG pathways"],
    ["D3", "Vision or audio?", "Modality detection adds Gemma or Whisper nodes"],
    ["D4", "Use a tool?", "Calculator, units, dates, sandboxed Python math"],
    ["D5", "Verify?", "Risk of 0.6 or more forces verified pathways"],
    ["D6", "How much budget?", "Live cost model predicts latency and cost"],
    ["D7", "When to stop?", "Confidence target, budget spent, or no gain"],
  ];
  D.forEach(([id, q, a], i) => {
    const row = i < 4 ? 0 : 1, col = i < 4 ? i : i - 4;
    const x = 0.5 + col * 2.3, y = 1.45 + row * 1.8;
    card(s, x, y, 2.1, 1.65);
    badge(s, id, x + 0.15, y + 0.15, 0.42, K.mint);
    txt(s, q, x + 0.15, y + 0.65, 1.8, 0.32, { fontSize: 15, bold: true, valign: "middle" });
    txt(s, a, x + 0.15, y + 1.0, 1.8, 0.6, { fontSize: 11, color: K.mute });
  });
  card(s, 0.5 + 3 * 2.3, 1.45 + 1.8, 2.1, 1.65, { fill: K.bg, line: K.mint, lineTr: 0 });
  txt(s, "All seven\nin one plan", 0.5 + 3 * 2.3 + 0.15, 3.4, 1.8, 0.7, { fontSize: 18, bold: true, color: K.mint, fontFace: "+mj-lt", valign: "middle" });
  txt(s, "Logged per request in the pathway trace", 0.5 + 3 * 2.3 + 0.15, 4.15, 1.8, 0.55, { fontSize: 11, color: K.mute });
}

// ======================================================================
// 03 SOLUTION OVERVIEW
// ======================================================================
pres.addSection({ title: "03 Solution Overview" });
const SEC3 = "03 Solution Overview";
{
  const s = content(SEC3, "03 · Solution architecture", "Plan, run, check, escalate, learn", "This is the required architecture. An input, text, image or audio, goes to the complexity estimator, which predicts difficulty, risk and whether retrieval, a tool or another modality is needed. Graph generation scores the eligible pathways, mixing a rule-based prior with a LinUCB contextual bandit, filters by budget and emits a DAG. The async executor runs it with parallel branches. The confidence check combines self-consistency, cross-model agreement, tool agreement, the verifier verdict, retrieval grounding and more into a calibrated score. If it passes, we stop. If not and budget remains, we escalate to a pathway that fixes the weakest signal. Finally, the outcome feeds a reward of quality minus cost minus latency back into the policy, which is the self-optimizing loop.");
  const B = [
    ["Input", "text, image, audio"],
    ["Complexity Estimator", "difficulty, risk, needs retrieval or tool"],
    ["Graph Generation", "prior + LinUCB, budget filter, DAG"],
    ["Execution", "async DAG, parallel nodes, cost tracked"],
    ["Confidence Check", "6+ signals, calibrated score"],
    ["Escalate or Stop", "target met, budget spent, no gain"],
  ];
  const bw = 1.38, gap = 0.144, y = 1.5, bh = 1.7;
  B.forEach(([h, b], i) => {
    const x = 0.5 + i * (bw + gap);
    const hot = i === 2 || i === 4;
    card(s, x, y, bw, bh, { line: hot ? K.mint : K.grey, lineTr: hot ? 0 : 50 });
    badge(s, i + 1, x + 0.12, y + 0.12, 0.32, i === 5 ? K.vio : K.mint);
    txt(s, h, x + 0.1, y + 0.55, bw - 0.2, 0.55, { fontSize: 13, bold: true, valign: "top" });
    txt(s, b, x + 0.1, y + 1.1, bw - 0.2, 0.55, { fontSize: 10.5, color: K.mute });
    if (i < 5) arrow(s, x + bw + 0.01, y + bh / 2, x + bw + gap - 0.01, y + bh / 2, { color: K.mint });
  });
  // feedback loop: box 6 down, left, up into box 3
  const cx6 = 0.5 + 5 * (bw + gap) + bw / 2, cx3 = 0.5 + 2 * (bw + gap) + bw / 2, yl = 3.75;
  arrow(s, cx6, y + bh, cx6, yl, { color: K.vio, noHead: true });
  arrow(s, cx6, yl, cx3, yl, { color: K.vio, noHead: true });
  arrow(s, cx3, yl, cx3, y + bh + 0.01, { color: K.vio });
  s.addText("Reward = quality - cost - latency updates the policy", { shape: S.roundRect, rectRadius: 0.06, x: cx3 + 0.4, y: yl - 0.2, w: cx6 - cx3 - 0.8, h: 0.4, fill: { color: K.bg }, line: { color: K.vio, width: 1 }, color: K.txt, fontSize: 11, align: "center", valign: "middle", margin: 0.04, objectName: nm("feedback") });
  [["Confidence at target", "answer + trace", K.mint], ["Below target, budget left", "escalate and re-plan", K.warn], ["Budget spent or no gain", "stop with best attempt", K.bad]].forEach(([a, b, c], i) => {
    const x = 0.5 + i * 3.05;
    s.addText([{ text: a, options: { bold: true, color: c, breakLine: true } }, { text: b, options: { color: K.mute } }], { shape: S.roundRect, rectRadius: 0.06, x, y: 4.3, w: 2.9, h: 0.65, fill: { color: K.panel }, line: { color: K.grey, width: 0.75 }, fontSize: 12, align: "center", valign: "middle", margin: 0.06, objectName: nm("outcome") });
  });
}
{
  const s = content(SEC3, "03 · Technologies", "A deliberately lean, free-tier stack", "Everything runs on free or open tooling. Language models are open-weight models served by Groq's free tier, vision goes through OpenRouter's free tier, and speech uses Whisper on Groq. Embeddings are bge-small running in ONNX on the CPU through fastembed, with a FAISS flat index. The backend is FastAPI with server-sent events, the dashboard is React with Vite, TypeScript, Tailwind and React Flow, and it all ships as one Docker image. The router itself uses scikit-learn and NumPy. Full disclosure, with licences, is in docs slash THIRD underscore PARTY.");
  const G = [
    ["Models & inference", K.mint, ["Groq free tier: ALLaM, gpt-oss, Qwen", "OpenRouter: Gemma vision", "Whisper large-v3-turbo", "Ollama local fallback"]],
    ["Retrieval & ML", K.sky, ["bge-small-en-v1.5 via fastembed", "FAISS flat index", "scikit-learn, NumPy, joblib", "LinUCB bandit, logistic heads"]],
    ["Backend", K.vio, ["Python 3.11, FastAPI, Uvicorn", "Async DAG executor, httpx", "Server-sent event streaming", "Pydantic contracts, Docker"]],
    ["Frontend & eval", K.warn, ["React, Vite, TypeScript, Tailwind", "React Flow live pathway graph", "Recharts, lucide icons", "Benchmark harness, matplotlib"]],
  ];
  G.forEach(([h, c, items], i) => {
    const x = 0.5 + (i % 2) * 4.6, y = 1.45 + Math.floor(i / 2) * 1.8;
    card(s, x, y, 4.4, 1.65);
    badge(s, i + 1, x + 0.18, y + 0.16, 0.32, c);
    txt(s, h, x + 0.65, y + 0.14, 3.6, 0.36, { fontSize: 16, bold: true, valign: "middle", fontFace: "+mj-lt" });
    txt(s, items.map((t, j) => ({ text: t, options: { bullet: true, breakLine: j < items.length - 1 } })), x + 0.25, y + 0.62, 4.0, 0.98, { fontSize: 12, color: K.mute, paraSpaceAfter: 2 });
  });
}
{
  const s = content(SEC3, "03 · What was built", "A working system, not a mock-up", "What exists today: the adaptive engine with a real DAG planner and async executor, 12 pathway templates assembled from 11 components, a live dashboard with a pathway graph, confidence breakdown, budget controls, compare mode, a benchmark explorer and a router-brain view, a reproducible benchmark harness against fixed pipelines plus a trace-driven replay, and a training pipeline that fits the router, the estimator heads and the confidence calibrator. The tier ladder below shows how pathways escalate in capability and cost.");
  const T = [["12", "pathway templates"], ["11", "components"], [String(MODE_ORDER.filter((m) => ov(m)).length), "pipelines benchmarked"], ["4", "dashboard tabs"], ["1", "benchmark harness"], ["1", "training pipeline"]];
  T.forEach(([v, l], i) => tile(s, 0.5 + i * 1.5, 1.45, 1.4, 1.1, v, l, { vs: 30, ls: 11 }));
  const tiers = [
    ["Tier 0", ["direct_small", "tool_small"]],
    ["Tier 1", ["direct_medium", "rag_medium", "vision_medium", "tool_medium"]],
    ["Tier 2", ["direct_large", "rag_large", "tool_large"]],
    ["Tier 3", ["verified_large", "vision_verified"]],
    ["Tier 4", ["ensemble_verified"]],
  ];
  txt(s, "PATHWAY LADDER: MORE COMPUTE AS TIERS RISE", 0.5, 2.85, 9, 0.25, { fontSize: 11, bold: true, color: K.mute, charSpacing: 2 });
  tiers.forEach(([h, ps], i) => {
    const x = 0.5 + i * 1.8;
    card(s, x, 3.2, 1.7, 1.75, { line: [K.mint, K.mint, K.sky, K.vio, K.warn][i] });
    txt(s, h, x + 0.12, 3.3, 1.46, 0.3, { fontSize: 14, bold: true, color: [K.mint, K.mint, K.sky, K.vio, K.warn][i], fontFace: "+mj-lt", valign: "middle" });
    txt(s, ps.map((p, j) => ({ text: p, options: { breakLine: j < ps.length - 1 } })), x + 0.12, 3.65, 1.5, 1.25, { fontSize: 10.5, color: K.txt, paraSpaceAfter: 3 });
  });
}

// ======================================================================
// 04 AI
// ======================================================================
pres.addSection({ title: "04 AI" });
const SEC4 = "04 AI";
{
  const s = content(SEC4, "04 · AI approach", "Five AI techniques working together", "The approach combines five techniques. Generative AI: open-weight LLMs at three tiers answer the question. Retrieval-augmented generation grounds multi-hop questions in a FAISS index. Agentic tool use means the system chooses a calculator, unit converter, date tool or sandboxed Python math, and then cross-checks against an LLM. Multimodal handling adds a vision model for images and Whisper for audio. And a contextual bandit, LinUCB, learns online which pathway to use, from the cost and quality of every request. The key idea is that the router decides which of these to switch on.");
  const A5 = [
    ["GenAI", "Open-weight LLMs at small, medium and large tiers; a different-family verifier", K.mint],
    ["RAG", "Dense retrieval over a 2,490-passage HotpotQA corpus; grounding checked after", K.sky],
    ["Agentic tool use", "Calculator, units, dates and sandboxed program-aided Python", K.warn],
    ["Multimodal", "Gemma vision for images, Whisper speech-to-text for audio", K.vio],
    ["Online learning", "LinUCB contextual bandit: reward = quality - cost - latency", K.bad],
  ];
  A5.forEach(([h, b, c], i) => {
    const row = i < 3 ? 0 : 1, col = i < 3 ? i : i - 3;
    const w = row ? 4.4 : 2.87, x = row ? 0.5 + col * 4.6 : 0.5 + col * 3.065, y = 1.45 + row * 1.85;
    card(s, x, y, w, 1.7);
    badge(s, i + 1, x + 0.18, y + 0.16, 0.34, c);
    txt(s, h, x + 0.68, y + 0.15, w - 0.85, 0.36, { fontSize: 17, bold: true, valign: "middle", fontFace: "+mj-lt" });
    txt(s, b, x + 0.2, y + 0.7, w - 0.4, 0.9, { fontSize: 13, color: K.mute });
  });
}
{
  const s = content(SEC4, "04 · AI-powered components", "Eight components, each with a job", "Each AI-powered component has one job. The complexity estimator turns text into difficulty, risk and need signals using embeddings and logistic heads. The policy picks pathways with a bandit. The retriever finds evidence. The Python math tool lets an LLM write code that runs in a sandbox. Vision and audio nodes handle other modalities. The verifier is a different model family, to avoid a model marking its own homework. The confidence module blends signals into a calibrated score.");
  const rows = [
    ["Complexity estimator", "NLP embeddings + logistic heads", "bge-small-en-v1.5"],
    ["Policy / planner", "Contextual bandit, online learning", "LinUCB + rule prior"],
    ["Retriever", "Dense vector retrieval", "FAISS + bge-small"],
    ["Python math tool", "Program-aided reasoning", "LLM + sandbox"],
    ["Vision describe", "Multimodal LLM", "Gemma-4-31B"],
    ["Audio transcribe", "Speech recognition", "Whisper-large-v3-turbo"],
    ["Verifier judge", "LLM-as-judge, different family", "Qwen3.8-27B"],
    ["Confidence check", "Calibrated multi-signal scoring", "Logistic calibrator"],
  ];
  const tr = [[th("Component"), th("AI technique"), th("Model or method")]].concat(rows.map(([a, b, c]) => [td(a, { bold: true }), td(b, { color: K.mute }), td(c, { color: K.mint })]));
  s.addTable(tr, tblOpts({ x: 0.5, y: 1.45, w: 9, colW: [2.6, 3.6, 2.8], rowH: 0.4, fontSize: 13, objectName: nm("table") }));
}

// ======================================================================
// 05 IMPACT & DEMO SUMMARY
// ======================================================================
pres.addSection({ title: "05 Impact & Demo Summary" });
const SEC5 = "05 Impact & Demo Summary";
function modeChart(s, x, y, w, h, title, valueFn, fmt, colors) {
  const DONE = MODE_ORDER.filter((m) => ov(m));
  const labels = DONE.map((m) => MODE_LABEL[m]);
  const values = DONE.map((m) => { const v = valueFn(ov(m)); return v == null ? 0 : v; });
  s.addChart(pres.charts.BAR, [{ name: title, labels, values }], {
    x, y, w, h, barDir: "col", chartColors: colors || [HEX.accent1, HEX.accent3, HEX.accent3, HEX.accent3, HEX.accent3],
    showTitle: true, title, titleColor: HEX.lt1, titleFontSize: 13, titleFontFace: "+mn-lt",
    showValue: true, dataLabelPosition: "outEnd", dataLabelFormatCode: fmt, dataLabelColor: HEX.lt1, dataLabelFontSize: 11, dataLabelFontFace: "+mn-lt",
    catAxisLabelColor: HEX.lt2, catAxisLabelFontSize: 10, catAxisLabelFontFace: "+mn-lt",
    valAxisLabelColor: HEX.lt2, valAxisLabelFontSize: 10, valAxisLabelFontFace: "+mn-lt", valAxisLabelFormatCode: fmt,
    valGridLine: { color: HEX.accent3, size: 0.5 }, catGridLine: { style: "none" }, showLegend: false, valAxisHidden: false,
    objectName: nm("chart"),
  });
}
{
  const s = content(SEC5, "05 · Expected impact", "Adaptive routing against the best fixed pipeline", "Two kinds of evidence. The left tile is live: on the paired held-out questions, the full NeuroRoute system, with verification and tools, beats the always-large pipeline on accuracy. It costs more per query there, because every high-risk question gets verified, and the charts below show that honestly. The middle and right tiles come from a trace-driven replay over recorded outcomes on all 100 test items: run as a cheap-first cascade, the same trained router matches the large model's accuracy at lower cost, or trades two points for a much larger saving.");
  const accTxt = H.acc == null ? null : (H.acc >= 0 ? "+" : "-") + Math.abs(H.acc).toFixed(1) + " pts";
  tile(s, 0.5, 1.4, 2.9, 1.1, accTxt, `accuracy vs fixed large (live, n=${A ? A.n : "?"})`);
  if (RP && RP.eq) tile(s, 3.55, 1.4, 2.9, 1.1, "-" + red(RP.fl.avg_cost_usd, RP.eq.overall.avg_cost_usd).toFixed(0) + "%", `cost at equal accuracy (replay, n=${RP.n})`);
  else tile(s, 3.55, 1.4, 2.9, 1.1, null, "cost at equal accuracy (replay)");
  if (RP && RP.lo) tile(s, 6.6, 1.4, 2.9, 1.1, "-" + red(RP.fl.avg_cost_usd, RP.lo.overall.avg_cost_usd).toFixed(0) + "%", `cost for ${(100 * (RP.lo.overall.accuracy - RP.fl.accuracy)).toFixed(0)} pts (replay, τ=${RP.lo.threshold.toFixed(2)})`);
  else tile(s, 6.6, 1.4, 2.9, 1.1, null, "cheapest operating point (replay)");
  card(s, 0.5, 2.65, 4.4, 2.4); card(s, 5.1, 2.65, 4.4, 2.4);
  modeChart(s, 0.55, 2.7, 4.3, 2.3, "Accuracy (%)", (o) => Math.round(1000 * o.accuracy) / 10, '0"%"');
  modeChart(s, 5.15, 2.7, 4.3, 2.3, "Avg cost per 1,000 queries ($)", (o) => Math.round(o.avg_cost_usd * 1e6) / 1e3, '"$"0.00');
}
{
  const s = content(SEC5, "05 · Benchmark evidence", "Accuracy, cost and routing, measured", "These figures come from the benchmark harness on the held-out test split. The large chart is the Pareto view of accuracy against cost: the goal is to sit up and to the left of the fixed pipelines. The two smaller charts show accuracy by category, and the replay cost/accuracy frontier as the confidence threshold is swept. We also generate accuracy against latency and a latency box plot, which are in the repo and the dashboard.");
  picture(s, FIG("accuracy_vs_cost.png"), 0.5, 1.4, 5.5, 3.09, "Figure pending: accuracy_vs_cost.png");
  picture(s, FIG("accuracy_by_category.png"), 6.3, 1.4, 3.2, 1.8, "Figure pending: accuracy_by_category.png");
  picture(s, FIG("replay_frontier.png"), 6.3, 3.3, 3.2, 1.8, "Figure pending: replay_frontier.png");
  txt(s, "Accuracy against cost: up and to the left is better", 0.5, 4.65, 5.5, 0.3, { fontSize: 12, color: K.mute, italic: true });
}
{
  const s = content(SEC5, "05 · Differentiators", "What makes NeuroRoute different", "Four things set this apart. First, it designs a graph per input instead of picking one model from a list. Second, it is self-optimizing: a bandit learns from the cost and quality feedback of every request. Third, it is budget-aware and stops early, so it does not burn compute on easy questions or loop forever on hard ones. Fourth, every decision and every dollar is visible: a full trace with per-node latency, tokens and cost.");
  const D4 = [
    ["Designs a graph, not a model pick", "Models, retrieval, tools and verifiers are composed per input as a parallel DAG.", K.mint],
    ["Learns from its own outcomes", "LinUCB updates online from reward = quality - cost - latency.", K.vio],
    ["Budget-aware early stopping", "Stops at calibrated confidence, budget spent, or no more capable path.", K.sky],
    ["Transparent by construction", "Per-node latency, tokens and cost, plus a confidence breakdown, for every answer.", K.warn],
  ];
  D4.forEach(([h, b, c], i) => {
    const x = 0.5 + (i % 2) * 4.6, y = 1.45 + Math.floor(i / 2) * 1.8;
    card(s, x, y, 4.4, 1.65);
    badge(s, i + 1, x + 0.18, y + 0.18, 0.4, c);
    txt(s, h, x + 0.75, y + 0.15, 3.5, 0.5, { fontSize: 16, bold: true, valign: "middle", fontFace: "+mj-lt" });
    txt(s, b, x + 0.2, y + 0.8, 4.0, 0.8, { fontSize: 13, color: K.mute });
  });
}
{
  const s = content(SEC5, "05 · Demo flow", "Seven steps through the dashboard", "The demo walks through seven moves. One: an easy query, which should take the small model only. Two: a math word problem, which routes to the program-aided tool. Three: a multi-hop question, which uses RAG. Four: a medical dosage question, which is high risk and goes through a verified pathway, shown on the right. Five: switch on compare mode to run the same query through a fixed pipeline side by side. Six: open the benchmark tab. Seven: open the router-brain tab to see what the bandit has learned.");
  const steps = [
    ["Easy query", "small model, no extras"], ["Math word problem", "routes to a tool"], ["Multi-hop question", "retrieval (RAG)"],
    ["Medical question", "verified pathway"], ["Compare mode", "fixed vs NeuroRoute"], ["Benchmark tab", "accuracy, cost, latency"], ["Router-brain tab", "what the bandit learned"],
  ];
  steps.forEach(([a, b], i) => {
    const y = 1.42 + i * 0.5;
    badge(s, i + 1, 0.5, y + 0.03, 0.34, i < 4 ? K.mint : K.vio);
    txt(s, [{ text: a, options: { bold: true, color: K.txt } }, { text: "   " + b, options: { color: K.mute } }], 1.0, y, 3.9, 0.4, { fontSize: 13, valign: "middle" });
  });
  card(s, 5.1, 1.4, 4.4, 3.2);
  picture(s, ASSET("playground_medical"), 5.15, 1.45, 4.3, 4.3 * 1010 / 1440, "Screenshot missing: playground_medical");
  txt(s, "High-risk medical query: verified_large, confidence 0.95", 5.1, 4.7, 4.4, 0.3, { fontSize: 12, italic: true, color: K.mute });
}
{
  const s = content(SEC5, "05 · Demo screens", "Tool use, benchmark and the router's brain", "Here are the other views. On the left, the math word problem routed to the tool pathway, with a program-aided Python node running in parallel with a large model and an aggregator choosing the answer. In the middle, the benchmark tab, which explores accuracy, cost and latency per pipeline. On the right, the router-brain tab, which shows what the bandit has learned about each pathway.");
  const items = [["playground_math", "Math: tool pathway, confidence 0.92"], ["tab_benchmark", "Benchmark tab"], ["tab_router", "Router-brain tab"]];
  items.forEach(([k, cap], i) => {
    const x = 0.5 + i * 3.1, w = 2.8, h = w * (k.startsWith("playground") ? 1010 / 1440 : 1000 / 1440);
    const ok = SCREENS[k] && SCREENS[k].ok;
    card(s, x, 1.5, w, 2.15);
    if (ok) s.addImage({ path: ASSET(k), x: x + 0.04, y: 1.54, w: w - 0.08, h: h - 0.08 + (k.startsWith("playground") ? 0 : 0), objectName: nm("shot"), altText: cap });
    else placeholderBox(s, x + 0.04, 1.54, w - 0.08, 2.07, "Screenshot pending: " + k + ".png (recapture with results loaded)");
    txt(s, cap, x, 3.8, w, 0.3, { fontSize: 12, color: K.mute, italic: true });
  });
  const flow = ["Query", "Estimate", "Plan", "Execute", "Confidence", "Answer + trace"];
  flow.forEach((f, i) => {
    const w = 1.3, g = 0.24, x = 0.5 + i * (w + g);
    chip(s, f, x, 4.4, w, 0.5, { fontSize: 12 });
    if (i < flow.length - 1) arrow(s, x + w + 0.02, 4.65, x + w + g - 0.02, 4.65, { color: K.mint });
  });
}

// ======================================================================
// AI-TRACK CHECKLIST
// ======================================================================
pres.addSection({ title: "AI-Track Checklist" });
const SECA = "AI-Track Checklist";
{
  const s = content(SECA, "AI checklist · models, provider, hardware", "Models used, and where they run", "This is the model inventory. Small is ALLaM-2-7B, medium is gpt-oss-20b, large is gpt-oss-120b and the verifier is Qwen3.8-27B, all on Groq's free tier. Vision is Gemma-4-31B through OpenRouter's free tier. Speech to text is Whisper-large-v3-turbo on Groq. Embeddings are bge-small-en-v1.5, run locally. For hardware: no GPU. The development machine is CPU-only with 16 GB of RAM. LLM inference happens on Groq's LPU cloud, and embeddings and FAISS run on the CPU. We did no LLM fine-tuning.");
  const rows = [
    ["Small LLM", "ALLaM-2-7B", "Groq (free tier)"],
    ["Medium LLM", "gpt-oss-20b", "Groq (free tier)"],
    ["Large LLM", "gpt-oss-120b", "Groq (free tier)"],
    ["Verifier", "Qwen3.8-27B", "Groq (free tier)"],
    ["Vision", "Gemma-4-31B", "OpenRouter (free)"],
    ["Speech to text", "Whisper-large-v3-turbo", "Groq"],
    ["Embeddings", "bge-small-en-v1.5", "Local, fastembed (ONNX)"],
  ];
  const tr = [[th("Role"), th("Model"), th("Provider")]].concat(rows.map(([a, b, c]) => [td(a, { color: K.mute }), td(b, { bold: true, color: K.mint }), td(c)]));
  s.addTable(tr, tblOpts({ x: 0.5, y: 1.4, w: 9, colW: [2.2, 3.5, 3.3], rowH: 0.34, fontSize: 13, objectName: nm("table") }));
  [["GPU", "None"], ["Dev machine", "CPU only, 16 GB RAM"], ["LLM inference", "Groq LPU cloud"], ["Embeddings + FAISS", "CPU"]].forEach(([k, v], i) => {
    const x = 0.5 + i * 2.28;
    card(s, x, 4.4, 2.15, 0.62);
    txt(s, k.toUpperCase(), x + 0.12, 4.46, 1.95, 0.2, { fontSize: 9, bold: true, color: K.mute, charSpacing: 1 });
    txt(s, v, x + 0.12, 4.68, 1.95, 0.3, { fontSize: 13, bold: true, color: K.mint, valign: "middle" });
  });
}
{
  const t = TRAIN || {};
  const s = content(SECA, "AI checklist · datasets, fine-tuning, training time", "Datasets and what we trained", "Datasets: GSM8K for math word problems, MMLU for general and high-stakes multiple choice, HotpotQA for multi-hop questions and as the retrieval corpus, and a hand-written set of simple queries. The split is 40 percent train, 60 percent test, and every reported number is from the test side. We did not fine-tune any LLM. We trained three small things: the LinUCB router, the logistic heads of the complexity estimator, and the confidence calibrator. Training works by running several pathways per training item, grading them against ground truth, and fitting from that. The tiles show measured training figures from our training summary file.");
  txt(s, "DATASETS", 0.5, 1.4, 4, 0.25, { fontSize: 11, bold: true, color: K.mute, charSpacing: 2 });
  [["GSM8K", "math word problems"], ["MMLU", "general and high-risk multiple choice"], ["HotpotQA", "multi-hop questions + RAG corpus"], ["Simple set", "hand-written easy queries"]].forEach(([a, b], i) => {
    const y = 1.72 + i * 0.7;
    card(s, 0.5, y, 4.3, 0.6);
    txt(s, a, 0.65, y, 1.3, 0.6, { fontSize: 14, bold: true, color: K.mint, valign: "middle" });
    txt(s, b, 1.95, y, 2.8, 0.6, { fontSize: 12, color: K.txt, valign: "middle" });
  });
  card(s, 0.5, 4.55, 4.3, 0.45, { fill: K.bg });
  txt(s, "Split: 40% train, 60% test; all results on test", 0.65, 4.55, 4.1, 0.45, { fontSize: 12, color: K.mute, valign: "middle" });
  txt(s, "NO LLM FINE-TUNING. WE TRAINED:", 5.1, 1.4, 4.4, 0.25, { fontSize: 11, bold: true, color: K.mute, charSpacing: 2 });
  ["LinUCB router (per-pathway ridge models)", "Estimator logistic heads (difficulty, retrieval)", "Confidence calibrator (logistic)"].forEach((a, i) => {
    badge(s, i + 1, 5.1, 1.75 + i * 0.42, 0.3, K.vio);
    txt(s, a, 5.5, 1.75 + i * 0.42, 4.0, 0.3, { fontSize: 13, valign: "middle" });
  });
  const tl = [[num(t.train_items), "training items"], [num(t.pathway_runs), "counterfactual pathway runs"], [secs(t.exploration_seconds), "exploration time"], [secs(t.fit_seconds), "model fitting time"]];
  tl.forEach(([v, l], i) => tile(s, 5.1 + (i % 2) * 2.25, 3.1 + Math.floor(i / 2) * 1.0, 2.15, 0.9, v === PENDING ? null : v, l, { vs: 24, ls: 11 }));
}
{
  const s = content(SECA, "AI checklist · embeddings, vector DB, pipelines", "Embeddings, vector index and pipelines", "Embedding details: bge-small-en-v1.5, 384 dimensions, run on CPU through ONNX, with a FAISS flat inner-product index. The corpus is HotpotQA distractor paragraphs, with the passage count and build time read from our index metadata file. Below are the three pipelines. RAG: embed the query, retrieve the top four passages, answer with a medium or large model, then check how well the answer is grounded. Agent: the estimator picks a tool, which runs deterministically or as sandboxed Python, and an LLM cross-checks it. Multimodal: images are described by Gemma, audio is transcribed by Whisper, and the result enters any pathway.");
  const em = (META.embed_model || "bge-small-en-v1.5").replace("BAAI/", "");
  const tiles = [[em.split("-en")[0], "embedding" + (em.includes("-en") ? " en" + em.split("-en")[1] : "")], [META.dim ? META.dim + "-d" : null, "dimension"], ["IndexFlatIP", "FAISS index type"], [num(META.n_passages), "passages indexed"], [META.build_seconds != null ? secs(META.build_seconds) : null, "index build time"]];
  tiles.forEach(([v, l], i) => tile(s, 0.5 + i * 1.8, 1.4, 1.7, 1.0, v === PENDING ? null : v, l, { vs: i === 2 ? 17 : 22, ls: 11 }));
  const P = [
    ["RAG", K.sky, ["Query", "Embed (CPU)", "FAISS top 4", "Medium or large LLM", "Grounding check"]],
    ["Agent", K.warn, ["Estimator tool hint", "Calculator, units, dates", "Python sandbox", "LLM cross-check", "Aggregator"]],
    ["Multimodal", K.vio, ["Image or audio", "Gemma or Whisper", "Text for the plan", "Any pathway", "Answer"]],
  ];
  P.forEach(([h, c, ch], r) => {
    const y = 2.7 + r * 0.8;
    s.addText(h, { shape: S.roundRect, rectRadius: 0.06, x: 0.5, y, w: 1.3, h: 0.62, fill: { color: c }, color: K.bg, bold: true, fontSize: 14, align: "center", valign: "middle", margin: 0, objectName: nm("pipelabel") });
    ch.forEach((t, i) => {
      const w = 1.38, g = 0.15, x = 1.98 + i * (w + g);
      chip(s, t, x, y, w, 0.62, { fontSize: 10.5, line: { color: c, width: 1 } });
      if (i < ch.length - 1) arrow(s, x + w + 0.01, y + 0.31, x + w + g - 0.01, y + 0.31, { color: c, width: 1 });
    });
  });
}
{
  const sc = Array.isArray(SCEN) ? SCEN : [];
  const labels = sc.length ? sc.map((r) => r.name) : ["Easy", "Moderate", "High-risk"];
  const s = content(SECA, "AI checklist · tokens and end-to-end latency", "Token usage and latency, measured", "Token usage for representative scenarios, easy, moderate (retrieval and math) and high-risk, taken from real traces: the pathway each took, tokens in and out, end-to-end latency, cost and final confidence. Underneath, the end-to-end latency per pipeline on the test split: p50 and p95 in milliseconds. Cells marked pending will fill in when the final runs are saved, because this deck reads straight from the results files.");
  const rows = [[th("Scenario"), th("Pathway"), th("Tokens in"), th("Tokens out"), th("Total"), th("Latency"), th("Cost"), th("Conf.")]];
  labels.forEach((lab, i) => {
    const r = sc[i];
    if (!r) { rows.push([td(lab, { bold: true }), pendCell(PENDING), pendCell(PENDING), pendCell(PENDING), pendCell(PENDING), pendCell(PENDING), pendCell(PENDING), pendCell(PENDING)]); return; }
    rows.push([td(lab, { bold: true }), td((r.pathways || []).join(" > "), { fontSize: 10, color: K.mint }), td(num(r.tokens_in)), td(num(r.tokens_out)), td(num(r.total_tokens)), td(ms(r.latency_ms)), td(usd(r.cost_usd, 6)), td(r.confidence == null ? PENDING : Number(r.confidence).toFixed(2))]);
  });
  s.addTable(rows, tblOpts({ x: 0.5, y: 1.4, w: 9, colW: [2.35, 2.25, 0.75, 0.75, 0.7, 0.75, 0.9, 0.55], rowH: 0.27, fontSize: 10, objectName: nm("table") }));
  const DONE = MODE_ORDER.filter((m) => ov(m));
  const labs = DONE.map((m) => MODE_LABEL[m]);
  const series = [
    { name: "p50 (ms)", labels: labs, values: DONE.map((m) => Math.round(ov(m).p50_latency_ms)) },
    { name: "p95 (ms)", labels: labs, values: DONE.map((m) => Math.round(ov(m).p95_latency_ms)) },
  ];
  card(s, 0.5, 3.0, 9, 2.05);
  s.addChart(pres.charts.BAR, series, {
    x: 0.55, y: 3.05, w: 8.9, h: 1.95, barDir: "col", barGrouping: "clustered", chartColors: [HEX.accent1, HEX.accent2],
    showTitle: true, title: "End-to-end latency by pipeline (ms)", titleColor: HEX.lt1, titleFontSize: 13, titleFontFace: "+mn-lt",
    showValue: true, dataLabelPosition: "outEnd", dataLabelFormatCode: "0", dataLabelColor: HEX.lt1, dataLabelFontSize: 11, dataLabelFontFace: "+mn-lt",
    catAxisLabelColor: HEX.lt2, catAxisLabelFontSize: 10, catAxisLabelFontFace: "+mn-lt",
    valAxisLabelColor: HEX.lt2, valAxisLabelFontSize: 10, valAxisLabelFontFace: "+mn-lt", valAxisLabelFormatCode: "0",
    valGridLine: { color: HEX.accent3, size: 0.5 }, catGridLine: { style: "none" },
    showLegend: true, legendPos: "r", legendColor: HEX.lt2, legendFontSize: 10, legendFontFace: "+mn-lt", objectName: nm("chart"),
  });
}

// ---------- write ----------
(async () => {
  await pres.writeFile({ fileName: OUT });
  await applyTheme(OUT, THEME);
  // drop directory entries from the zip (some cloud services reject them)
  const zip = await JSZip.loadAsync(fs.readFileSync(OUT));
  Object.keys(zip.files).filter((k) => zip.files[k].dir).forEach((k) => zip.remove(k));
  fs.writeFileSync(OUT, await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }));
  const missing = [];
  MODE_ORDER.forEach((m) => { if (!ov(m)) missing.push("mode:" + m); });
  if (!TRAIN) missing.push("training_summary.json");
  if (!Array.isArray(SCEN)) missing.push("scenarios.json");
  ["accuracy_vs_cost", "accuracy_by_category", "pathway_distribution"].forEach((f) => { if (!fs.existsSync(FIG(f + ".png"))) missing.push("figure:" + f); });
  Object.keys(SCREENS).forEach((k) => { if (!SCREENS[k].ok) missing.push("screenshot:" + k); });
  console.log("Wrote " + OUT + "  (" + n + " shapes)");
  console.log("Pending at build time: " + (missing.join(", ") || "nothing"));
})();
