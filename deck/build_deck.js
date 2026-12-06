// NeuroRoute hackathon deck, neo-brutalist theme with Google-Slides-safe navigation.
// Every number comes from JSON files read at build time.
// Rebuild:  node deck/build_deck.js   (writes deck/NeuroRoute.pptx)
const fs = require("fs");
const path = require("path");
process.env.NODE_PATH = path.join(__dirname, "node_modules") + path.delimiter + (process.env.NODE_PATH || "");
require("module").Module._initPaths();
const pptxgen = require("pptxgenjs");
const JSZip = require("jszip");
const SKILL = "C:/Users/aanya/.claude/skills/synced/69c7a2a8-2e10-463b-b50f-a3297ad8acfd_270b5a8b-12c1-4c29-939f-147a49753da4/pptx";
const { applyTheme } = require(SKILL + "/scripts/apply_theme.js");

// ---------- links (empty string = "coming soon" sticker) ----------
const LINKS = { repo: "https://github.com/Aanya2175/NeuroRoute", video: "", demo: "" };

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

// ---------- neo-brutalist palette + type ----------
const INK = "111111", PAPER = "F4F1EA", YEL = "FFE14D", RED = "FF5A36", COB = "2F5BFF", MINT = "3DDC97", WHITE = "FFFFFF";
const MUTE = "3A3732", RDK = "C23A18";
const HF = "Arial Black", BF = "Arial", MF = "Courier New";
const D = 0.09, LW = 3; // hard shadow offset (in), outline width (pt)

const THEME = {
  name: "NeuroRoute Brutal",
  headFontFace: HF,
  bodyFontFace: BF,
  colors: {
    dk1: INK, lt1: PAPER, dk2: MUTE, lt2: WHITE,
    accent1: YEL, accent2: RED, accent3: COB, accent4: MINT, accent5: INK, accent6: "B8B2A3",
    hlink: COB, folHlink: INK,
  },
};

const pres = new pptxgen();
pres.layout = "LAYOUT_16x9"; // 10 x 5.625 in
pres.theme = { headFontFace: THEME.headFontFace, bodyFontFace: THEME.bodyFontFace };
pres.title = "NeuroRoute: Self-Optimizing AI Inference Architecture";
pres.author = "[Your name]";
pres.subject = "Hackathon submission, AI track";
const S = pres.ShapeType;

// ---------- sections / navigation model ----------
const SECS = [
  { title: "01 Basic Information", tab: "01", name: "Basic Information", color: YEL, fg: INK },
  { title: "02 Problem & Context", tab: "02", name: "Problem & Context", color: RED, fg: INK },
  { title: "03 Solution Overview", tab: "03", name: "Solution Overview", color: COB, fg: WHITE },
  { title: "04 AI", tab: "04", name: "AI", color: MINT, fg: INK },
  { title: "05 Impact & Demo Summary", tab: "05", name: "Impact & Demo Summary", color: YEL, fg: INK },
  { title: "AI-Track Checklist", tab: "AI", name: "AI-Track Checklist", color: WHITE, fg: INK },
];
const PLAN = []; // {sec, fn, agenda?}
const add = (sec, fn, extra = {}) => PLAN.push(Object.assign({ sec, fn }, extra));
const SLIDE_OF = []; // first slide number of each section (computed before building)
let AGENDA_NO = 2;
const jump = (n, tip) => ({ slide: n, tooltip: tip });

// ---------- layouts ----------
const FOOT = "NEUROROUTE // SELF-OPTIMIZING AI INFERENCE";
pres.defineSlideMaster({ title: "TITLE", background: { color: YEL }, objects: [] });
pres.defineSlideMaster({
  title: "CONTENT",
  background: { color: PAPER },
  objects: [
    { placeholder: { options: { name: "title", type: "title", x: 0.5, y: 0.52, w: 9, h: 0.7, fontSize: 22, bold: true, fontFace: HF, color: INK, align: "left", valign: "middle", margin: 0 }, text: "" } },
    { text: { text: FOOT, options: { x: 0.5, y: 5.3, w: 6, h: 0.22, fontSize: 9, fontFace: MF, bold: true, color: MUTE, margin: 0 } } },
  ],
  slideNumber: { x: 9.0, y: 5.3, w: 0.5, h: 0.22, fontSize: 10, fontFace: MF, bold: true, color: INK, align: "right", margin: 0 },
});

// ---------- helpers ----------
let n = 0;
const nm = (p) => `${p}_${++n}`;
const withLink = (o, link) => (link ? Object.assign(o, { hyperlink: link }) : o);
const shadow = (s, x, y, w, h, d = D) => s.addShape(S.rect, { x: x + d, y: y + d, w, h, fill: { color: INK }, line: { color: INK, width: 0.5 }, objectName: nm("shadow") });

function card(s, x, y, w, h, o = {}) {
  shadow(s, x, y, w, h, o.d || D);
  s.addShape(S.rect, withLink({ x, y, w, h, fill: { color: o.fill || WHITE }, line: { color: INK, width: o.lw || LW }, objectName: nm("card") }, o.link));
}
// filled box with text inside (and an optional shape-level link)
function boxText(s, text, x, y, w, h, o = {}) {
  if (!o.noShadow) shadow(s, x, y, w, h, o.d || D);
  const line = { color: INK, width: o.lw || LW };
  if (o.dash) line.dashType = o.dash;
  const opt = { shape: S.rect, x, y, w, h, fill: { color: o.fill || WHITE }, line, color: o.color || INK, fontFace: o.fontFace || BF, fontSize: o.fontSize || 12, bold: !!o.bold, align: o.align || "center", valign: o.valign || "middle", margin: 72 * (o.margin == null ? 0.06 : o.margin), objectName: nm(o.name || "box") };
  if (o.rotate) opt.rotate = o.rotate;
  if (o.italic) opt.italic = true;
  s.addText(text, withLink(opt, o.link));
}
function txt(s, text, x, y, w, h, o = {}) {
  s.addText(text, Object.assign({ x, y, w, h, fontSize: 14, fontFace: BF, color: INK, margin: 0, valign: "top", isTextBox: true, objectName: nm("text") }, o));
}
// Courier uppercase label
function label(s, text, x, y, w, h, o = {}) {
  txt(s, String(text).toUpperCase(), x, y, w, h, Object.assign({ fontFace: MF, fontSize: 11, bold: true, color: MUTE, valign: "middle" }, o));
}
function badge(s, text, x, y, d = 0.34, fill = YEL, tc = INK) {
  s.addText(String(text), { shape: S.ellipse, x, y, w: d, h: d, fill: { color: fill }, line: { color: INK, width: 2.5 }, color: tc, bold: true, fontFace: MF, fontSize: d > 0.4 ? 13 : 12, align: "center", valign: "middle", margin: 0, objectName: nm("badge") });
}
function chip(s, text, x, y, w, h, o = {}) {
  boxText(s, text, x, y, w, h, Object.assign({ d: 0.06, lw: 2.5, fontSize: 11, bold: true, margin: 0.04, name: "chip" }, o));
}
function arrow(s, x1, y1, x2, y2, o = {}) {
  const x = Math.min(x1, x2), y = Math.min(y1, y2);
  s.addShape(S.line, { x, y, w: Math.abs(x2 - x1), h: Math.abs(y2 - y1), flipH: x2 < x1, flipV: y2 < y1, line: { color: INK, width: o.width || 3, endArrowType: o.noHead ? undefined : "triangle" }, objectName: nm("arrow") });
}
// big number + label tile. value == null -> shows "pending".
function tile(s, x, y, w, h, value, labelText, o = {}) {
  const pend = value == null || value === PENDING;
  card(s, x, y, w, h, { fill: pend ? WHITE : o.fill || YEL });
  txt(s, pend ? PENDING : value, x + 0.12, y + 0.06, w - 0.24, h * 0.5, { fontSize: o.vs || 28, fontFace: HF, color: pend ? RDK : INK, valign: "middle" });
  txt(s, labelText, x + 0.12, y + h * 0.54, w - 0.24, h * 0.42, { fontSize: o.ls || 12, bold: true, color: INK });
}
function sticker(s, text, x, y, w, h, fill, rotate, o = {}) {
  boxText(s, String(text).toUpperCase(), x, y, w, h, Object.assign({ fill, rotate, noShadow: true, lw: 2.5, fontFace: MF, bold: true, fontSize: 11, name: "sticker" }, o));
}
function placeholderBox(s, x, y, w, h, labelText) {
  boxText(s, labelText, x, y, w, h, { fill: WHITE, dash: "dash", color: RDK, fontFace: MF, bold: true, fontSize: 11, margin: 0.1, name: "placeholder" });
}
function picture(s, file, x, y, w, h, missingLabel) {
  if (file && fs.existsSync(file)) {
    shadow(s, x, y, w, h);
    s.addImage({ path: file, x, y, w, h, objectName: nm("image"), altText: path.basename(file) });
    s.addShape(S.rect, { x, y, w, h, line: { color: INK, width: LW }, objectName: nm("frame") });
  } else placeholderBox(s, x, y, w, h, missingLabel);
}
const tblOpts = (o) => Object.assign({ fontSize: 12, fontFace: BF, color: INK, border: { type: "solid", pt: 2, color: INK }, valign: "middle", margin: [0.03, 0.08, 0.03, 0.08] }, o);
const th = (t) => ({ text: t, options: { bold: true, color: YEL, fill: { color: INK } } });
const td = (t, o = {}) => ({ text: String(t), options: Object.assign({ fill: { color: WHITE } }, o) });
const pendCell = (t) => (t === PENDING ? td(t, { color: RDK, italic: true, bold: true }) : td(t));
const chartBase = () => ({
  catAxisLabelColor: INK, catAxisLabelFontSize: 10, catAxisLabelFontFace: BF,
  valAxisLabelColor: INK, valAxisLabelFontSize: 10, valAxisLabelFontFace: BF,
  valGridLine: { color: "C9C4B5", size: 0.5 }, catGridLine: { style: "none" },
  showTitle: true, titleColor: INK, titleFontSize: 12, titleFontFace: BF,
  showValue: true, dataLabelPosition: "outEnd", dataLabelColor: INK, dataLabelFontSize: 11, dataLabelFontFace: BF, dataLabelFontBold: true,
  dataBorder: { pt: 2, color: INK },
});

// persistent navigation strip: section tabs + link back to the agenda
function nav(s, cur) {
  const tw = 0.42, g = 0.06, aw = 1.0;
  let x = 9.4 - (aw + 0.1 + 6 * tw + 5 * g);
  const y = 0.14, h = 0.28;
  SECS.forEach((sec, i) => {
    const on = i === cur;
    boxText(s, sec.tab, x, y, tw, h, { d: 0.04, lw: 2, fill: on ? INK : sec.color, color: on ? YEL : sec.fg, fontFace: MF, bold: true, fontSize: 10, margin: 0, link: jump(SLIDE_OF[i], "Go to " + sec.title), name: "tab" });
    x += tw + g;
  });
  x += 0.1 - g;
  boxText(s, "\u2630 AGENDA", x, y, aw, h, { d: 0.04, lw: 2, fill: cur === -1 ? INK : WHITE, color: cur === -1 ? YEL : INK, fontFace: MF, bold: true, fontSize: 10, margin: 0, link: jump(AGENDA_NO, "Back to the agenda"), name: "tab" });
}
function content(sec, kicker, title, notes) {
  const s = pres.addSlide({ masterName: "CONTENT", sectionTitle: sec === -1 ? SECS[0].title : SECS[sec].title });
  nav(s, sec);
  const sc = SECS[sec === -1 ? 0 : sec];
  boxText(s, kicker.toUpperCase(), 0.5, 0.14, kicker.length * 0.0834 + 0.32, 0.28, { d: 0.04, lw: 2, fill: sc.color, color: sc.fg, fontFace: MF, bold: true, fontSize: 10, margin: 0, name: "kicker" });
  s.addText(title, { placeholder: "title" });
  s.addNotes(notes);
  return s;
}

// ======================================================================
// 01 BASIC INFORMATION
// ======================================================================
add(0, () => {
  const s = pres.addSlide({ masterName: "TITLE", sectionTitle: SECS[0].title });
  s.addNotes("Welcome. This is NeuroRoute, our entry in the AI track. The one-line pitch: every input gets its own compute path, instead of every input going through one fixed model. The personal details on this slide are placeholders to fill in before submission.");
  boxText(s, "01 \u00B7 BASIC INFORMATION", 0.6, 0.5, 3.0, 0.34, { fill: WHITE, fontFace: MF, bold: true, fontSize: 12, margin: 0, name: "kicker" });
  txt(s, "NeuroRoute", 0.6, 1.0, 8.8, 1.1, { fontSize: 66, fontFace: HF, valign: "middle" });
  txt(s, "Self-Optimizing AI Inference Architecture", 0.6, 2.1, 8.8, 0.5, { fontSize: 20, fontFace: HF, valign: "middle" });
  txt(s, "Every input gets its own compute path.", 0.6, 2.65, 8.8, 0.4, { fontSize: 18, italic: true, bold: true, color: INK });
  [["Full name", "[Your name]"], ["Track name", "AI"], ["Project ID", "[Project ID]"]].forEach(([k, v], i) => {
    const x = 0.6 + i * 3.0;
    card(s, x, 3.4, 2.7, 1.1);
    label(s, k, x + 0.18, 3.5, 2.4, 0.28);
    txt(s, v, x + 0.18, 3.85, 2.4, 0.5, { fontSize: 20, fontFace: HF, valign: "middle", color: v.startsWith("[") ? RDK : INK });
  });
  // pathway motif: small node chain, top right
  [["small", MINT], ["RAG", WHITE], ["large", COB], ["verify", RED]].forEach(([l, c], i) => {
    const x = 6.9 + i * 0.7;
    s.addText(l, { shape: S.ellipse, x, y: 0.45, w: 0.62, h: 0.62, fill: { color: c }, line: { color: INK, width: 2.5 }, color: c === COB ? WHITE : INK, bold: true, fontFace: MF, fontSize: 8, align: "center", valign: "middle", margin: 0, objectName: nm("node") });
  });
  sticker(s, "AI track", 7.7, 1.75, 1.5, 0.45, RED, 6, { fontSize: 14 });
  boxText(s, "\u2197 REPO: github.com/Aanya2175/NeuroRoute", 0.6, 4.8, 4.6, 0.36, { fill: WHITE, fontFace: MF, bold: true, fontSize: 11, margin: 0, link: LINKS.repo ? { url: LINKS.repo, tooltip: "Open the GitHub repository" } : undefined, name: "repolink" });
  boxText(s, "OPEN AGENDA \u2192", 7.0, 4.8, 2.4, 0.36, { fill: INK, color: YEL, fontFace: MF, bold: true, fontSize: 12, margin: 0, link: jump(AGENDA_NO, "Go to the agenda"), name: "agendabtn" });
});

// agenda
add(0, () => {
  const s = content(-1, "Agenda \u00B7 click a block", "Agenda: jump to any section", "This is the map of the pitch. Each block jumps to the first slide of its section: basic info, problem and context, solution overview, the AI approach, impact and demo, and the AI-track checklist. Every slide after this one has a small tab strip at the top that does the same thing.");
  SECS.forEach((sec, i) => {
    const x = 0.5 + (i % 3) * 3.05, y = 1.45 + Math.floor(i / 3) * 1.85;
    boxText(s, [
      { text: sec.tab, options: { fontFace: HF, fontSize: 34, breakLine: true } },
      { text: sec.name, options: { fontFace: HF, fontSize: 12, breakLine: true } },
      { text: "\u2192 SLIDE " + SLIDE_OF[i], options: { fontFace: MF, bold: true, fontSize: 11 } },
    ], x, y, 2.85, 1.65, { fill: sec.color, color: sec.fg, align: "left", margin: 0.18, link: jump(SLIDE_OF[i], "Go to " + sec.title), name: "agendablock" });
  });
}, { agenda: true });

// ======================================================================
// 02 PROBLEM & CONTEXT
// ======================================================================
add(1, () => {
  const s = content(1, "02 · Problem & context", "One fixed pipeline fits no input", "Today most production AI stacks hard-wire Input, Model, Output. That means a greeting is billed like a multi-hop legal question, while the hard question still gets only one unverified pass. Teams end up choosing between overspending, always running the big model, and under-serving, always running the cheap one. Neither is safe for high-stakes answers. The brief asks us to build a system that designs its own computational pathway for every input.");
  [["\"Hi, how are you?\"", MINT], ["Multi-step word problem", YEL], ["Medication dosage risk", RED]].forEach(([t, c], i) => {
    boxText(s, t, 0.5, 1.5 + i * 0.62, 2.6, 0.46, { fill: c, d: 0.06, lw: 2.5, fontSize: 13, bold: true, name: "query" });
    arrow(s, 3.16, 1.73 + i * 0.62, 4.0, 2.4);
  });
  boxText(s, "One fixed model\nsame cost, same path", 4.0, 1.8, 2.3, 1.2, { fill: COB, color: WHITE, fontFace: HF, fontSize: 14, name: "fixedmodel" });
  arrow(s, 6.4, 2.4, 7.1, 2.4);
  boxText(s, "Answer\nunchecked", 7.1, 1.95, 1.7, 0.9, { fill: WHITE, bold: true, fontSize: 14, name: "out" });
  [["Overspend", "Easy queries pay the large-model price in dollars and milliseconds."], ["Under-serve", "Hard, risky queries get one pass with no retrieval, tool or verification."]].forEach(([h, b], i) => {
    const x = 0.5 + i * 4.6;
    card(s, x, 3.5, 4.3, 1.5);
    badge(s, i + 1, x + 0.2, 3.7, 0.38, i ? RED : YEL);
    txt(s, h, x + 0.75, 3.7, 3.4, 0.38, { fontSize: 16, fontFace: HF, valign: "middle" });
    txt(s, b, x + 0.2, 4.25, 3.9, 0.65, { fontSize: 14, color: MUTE });
  });
});
add(1, () => {
  const cs = FS && FL ? (FL.avg_cost_usd / FS.avg_cost_usd).toFixed(1) + "x" : null;
  const ls = FS && FL ? (FL.avg_latency_ms / FS.avg_latency_ms).toFixed(1) + "x" : null;
  const hr = MODES.fixed_small && MODES.fixed_small.per_category && MODES.fixed_small.per_category.high_risk;
  const s = content(1, "02 · Problem & context", "Who needs it, and why it matters", "Our users are platform and ML-infra teams serving LLM features at scale, product teams whose traffic mixes trivial and expert queries, and regulated domains such as health, legal and finance that need verification on risky answers without paying for it on every request. The three stakes are cost, latency and risk. The numbers on the right are measured on our held-out test split: how much more the large model costs and how much slower it is than the small one, and how often the small model alone fails on high-risk questions.");
  card(s, 0.5, 1.45, 3.9, 3.55);
  label(s, "Target users", 0.7, 1.58, 3.5, 0.28);
  [["Platform & ML-infra teams", "serving LLM features at scale"], ["Product teams", "support bots, copilots, search"], ["Regulated domains", "health, legal, finance"]].forEach(([a, b], i) => {
    const y = 2.05 + i * 0.95;
    badge(s, i + 1, 0.7, y + 0.04, 0.36, [YEL, MINT, RED][i]);
    txt(s, a, 1.22, y, 3.05, 0.32, { fontSize: 14, bold: true, valign: "middle" });
    txt(s, b, 1.22, y + 0.34, 3.05, 0.3, { fontSize: 13, color: MUTE });
  });
  [["Cost", cs, "large vs small cost per query", YEL], ["Latency", ls, "large vs small avg latency", MINT], ["Risk", hr ? pct(hr.accuracy) : null, "high-risk accuracy, small model only", RED]].forEach(([h, v, l, c], i) => {
    const y = 1.45 + i * 1.2;
    card(s, 4.65, y, 4.7, 1.1, { fill: v == null ? WHITE : c });
    txt(s, h, 4.85, y + 0.1, 1.9, 0.38, { fontSize: 17, fontFace: HF, valign: "middle" });
    txt(s, l, 4.85, y + 0.55, 2.4, 0.45, { fontSize: 12, bold: true });
    txt(s, v == null ? PENDING : v, 7.15, y + 0.12, 2.05, 0.86, { fontSize: 34, fontFace: HF, color: v == null ? RDK : INK, align: "right", valign: "middle" });
  });
});
add(1, () => {
  const s = content(1, "02 · Mapped challenge", "Seven decisions, one planned graph", "The brief does not only ask which model to run. It lists seven decisions: which model, whether to retrieve, whether vision or audio is needed, whether to call a tool, whether another model should verify, how much budget to spend, and when to stop. NeuroRoute makes every one of them explicitly, per input, and records them in the pathway trace you will see in the demo.");
  const Dd = [
    ["D1", "Which model?", "12 pathways across small, medium and large tiers"],
    ["D2", "Retrieve?", "Estimator flags multi-hop cues, RAG pathways"],
    ["D3", "Vision or audio?", "Modality detection adds Gemma or Whisper nodes"],
    ["D4", "Use a tool?", "Calculator, units, dates, sandboxed Python math"],
    ["D5", "Verify?", "Risk of 0.6 or more forces verified pathways"],
    ["D6", "How much budget?", "Live cost model predicts latency and cost"],
    ["D7", "When to stop?", "Confidence target, budget spent, or no gain"],
  ];
  Dd.forEach(([id, q, a], i) => {
    const row = i < 4 ? 0 : 1, col = i < 4 ? i : i - 4;
    const x = 0.5 + col * 2.3, y = 1.45 + row * 1.8;
    card(s, x, y, 2.1, 1.65);
    badge(s, id, x + 0.15, y + 0.15, 0.44, [YEL, MINT, RED, YEL, MINT, RED, YEL][i]);
    txt(s, q, x + 0.15, y + 0.68, 1.85, 0.32, { fontSize: 14, bold: true, valign: "middle" });
    txt(s, a, x + 0.15, y + 1.02, 1.82, 0.6, { fontSize: 11, color: MUTE });
  });
  const lx = 0.5 + 3 * 2.3;
  card(s, lx, 3.25, 2.1, 1.65, { fill: COB });
  txt(s, "All seven\nin one plan", lx + 0.15, 3.38, 1.85, 0.7, { fontSize: 16, fontFace: HF, color: YEL, valign: "middle" });
  txt(s, "Logged per request in the pathway trace", lx + 0.15, 4.15, 1.82, 0.65, { fontSize: 11, bold: true, color: WHITE });
});

// ======================================================================
// 03 SOLUTION OVERVIEW
// ======================================================================
add(2, () => {
  const s = content(2, "03 · Solution architecture", "Plan, run, check, escalate, learn", "This is the required architecture. An input, text, image or audio, goes to the complexity estimator, which predicts difficulty, risk and whether retrieval, a tool or another modality is needed. Graph generation scores the eligible pathways, mixing a rule-based prior with a LinUCB contextual bandit, filters by budget and emits a DAG. The async executor runs it with parallel branches. The confidence check combines self-consistency, cross-model agreement, tool agreement, the verifier verdict, retrieval grounding and more into a calibrated score. If it passes, we stop. If not and budget remains, we escalate to a pathway that fixes the weakest signal. Finally, the outcome feeds a reward of quality minus cost minus latency back into the policy, which is the self-optimizing loop.");
  const B = [
    ["Input", "text, image, audio"],
    ["Complexity Estimator", "difficulty, risk, needs retrieval or tool"],
    ["Graph Generation", "prior + LinUCB, budget filter, DAG"],
    ["Execution", "async DAG, parallel nodes, cost tracked"],
    ["Confidence Check", "6+ signals, calibrated score"],
    ["Escalate or Stop", "target met, budget spent, no gain"],
  ];
  const bw = 1.25, gap = 0.25, y = 1.45, bh = 1.75;
  B.forEach(([h, b], i) => {
    const x = 0.5 + i * (bw + gap);
    const hot = i === 2 || i === 4;
    card(s, x, y, bw, bh, { fill: hot ? YEL : WHITE });
    badge(s, i + 1, x + 0.1, y + 0.1, 0.32, i === 5 ? COB : MINT, i === 5 ? WHITE : INK);
    txt(s, h, x + 0.1, y + 0.52, bw - 0.18, 0.5, { fontSize: 12, bold: true });
    txt(s, b, x + 0.1, y + 1.05, bw - 0.18, 0.66, { fontSize: 10.5, color: MUTE });
    if (i < 5) arrow(s, x + bw + 0.1, y + bh / 2, x + bw + gap - 0.01, y + bh / 2);
  });
  // feedback loop: box 6 down, left, up into box 3
  const cx6 = 0.5 + 5 * (bw + gap) + bw / 2, cx3 = 0.5 + 2 * (bw + gap) + bw / 2, yl = 3.75;
  arrow(s, cx6, y + bh + 0.09, cx6, yl, { noHead: true });
  arrow(s, cx6, yl, cx3, yl, { noHead: true });
  arrow(s, cx3, yl, cx3, y + bh + 0.1);
  boxText(s, "Reward = quality - cost - latency updates the policy", cx3 + 0.45, yl - 0.25, cx6 - cx3 - 0.9, 0.5, { fill: COB, color: WHITE, bold: true, fontSize: 11, d: 0.06, lw: 2.5, name: "feedback" });
  [["Confidence at target", "answer + trace", MINT], ["Below target, budget left", "escalate and re-plan", YEL], ["Budget spent or no gain", "stop with best attempt", RED]].forEach(([a, b, c], i) => {
    boxText(s, [{ text: a, options: { bold: true, breakLine: true } }, { text: b, options: {} }], 0.5 + i * 3.05, 4.3, 2.85, 0.68, { fill: c, fontSize: 12, name: "outcome" });
  });
});
add(2, () => {
  const s = content(2, "03 · Technologies", "A deliberately lean, free-tier stack", "Everything runs on free or open tooling. Language models are open-weight models served by Groq's free tier, vision goes through OpenRouter's free tier, and speech uses Whisper on Groq. Embeddings are bge-small running in ONNX on the CPU through fastembed, with a FAISS flat index. The backend is FastAPI with server-sent events, the dashboard is React with Vite, TypeScript, Tailwind and React Flow, and it all ships as one Docker image. The router itself uses scikit-learn and NumPy. Full disclosure, with licences, is in docs slash THIRD underscore PARTY.");
  const G = [
    ["Models & inference", MINT, ["Groq free tier: ALLaM, gpt-oss, Qwen", "OpenRouter: Gemma vision", "Whisper large-v3-turbo", "Ollama local fallback"]],
    ["Retrieval & ML", YEL, ["bge-small-en-v1.5 via fastembed", "FAISS flat index", "scikit-learn, NumPy, joblib", "LinUCB bandit, logistic heads"]],
    ["Backend", RED, ["Python 3.11, FastAPI, Uvicorn", "Async DAG executor, httpx", "Server-sent event streaming", "Pydantic contracts, Docker"]],
    ["Frontend & eval", COB, ["React, Vite, TypeScript, Tailwind", "React Flow live pathway graph", "Recharts, lucide icons", "Benchmark harness, matplotlib"]],
  ];
  G.forEach(([h, c, items], i) => {
    const x = 0.5 + (i % 2) * 4.6, y = 1.45 + Math.floor(i / 2) * 1.8;
    card(s, x, y, 4.3, 1.65);
    badge(s, i + 1, x + 0.18, y + 0.14, 0.34, c, c === COB ? WHITE : INK);
    txt(s, h, x + 0.68, y + 0.13, 3.5, 0.38, { fontSize: 15, fontFace: HF, valign: "middle" });
    txt(s, items.map((t, j) => ({ text: t, options: { bullet: true, breakLine: j < items.length - 1 } })), x + 0.22, y + 0.62, 3.95, 0.98, { fontSize: 12, color: MUTE, paraSpaceAfter: 2 });
  });
});
add(2, () => {
  const s = content(2, "03 · What was built", "A working system, not a mock-up", "What exists today: the adaptive engine with a real DAG planner and async executor, 12 pathway templates assembled from 11 components, a live dashboard with a pathway graph, confidence breakdown, budget controls, compare mode, a benchmark explorer and a router-brain view, a reproducible benchmark harness against fixed pipelines plus a trace-driven replay, and a training pipeline that fits the router, the estimator heads and the confidence calibrator. The tier ladder below shows how pathways escalate in capability and cost.");
  const T = [["12", "pathway templates"], ["11", "components"], [String(MODE_ORDER.filter((m) => ov(m)).length), "pipelines benchmarked"], ["4", "dashboard tabs"], ["1", "benchmark harness"], ["1", "training pipeline"]];
  T.forEach(([v, l], i) => tile(s, 0.5 + i * 1.5, 1.45, 1.4, 1.1, v, l, { vs: 30, ls: 11, fill: i % 2 ? MINT : YEL }));
  const tiers = [
    ["Tier 0", ["direct_small", "tool_small"], MINT, INK],
    ["Tier 1", ["direct_medium", "rag_medium", "vision_medium", "tool_medium"], YEL, INK],
    ["Tier 2", ["direct_large", "rag_large", "tool_large"], COB, WHITE],
    ["Tier 3", ["verified_large", "vision_verified"], RED, INK],
    ["Tier 4", ["ensemble_verified"], WHITE, INK],
  ];
  label(s, "Pathway ladder: more compute as tiers rise", 0.5, 2.78, 9, 0.28);
  tiers.forEach(([h, ps, fill, fg], i) => {
    const x = 0.5 + i * 1.8;
    card(s, x, 3.15, 1.7, 1.85, { fill });
    txt(s, h, x + 0.12, 3.25, 1.46, 0.32, { fontSize: 14, fontFace: HF, color: fg, valign: "middle" });
    txt(s, ps.map((p, j) => ({ text: p, options: { breakLine: j < ps.length - 1 } })), x + 0.12, 3.65, 1.52, 1.3, { fontSize: 10, fontFace: MF, bold: true, color: fg, paraSpaceAfter: 3 });
  });
});

// ======================================================================
// 04 AI
// ======================================================================
add(3, () => {
  const s = content(3, "04 · AI approach", "Five AI techniques working together", "The approach combines five techniques. Generative AI: open-weight LLMs at three tiers answer the question. Retrieval-augmented generation grounds multi-hop questions in a FAISS index. Agentic tool use means the system chooses a calculator, unit converter, date tool or sandboxed Python math, and then cross-checks against an LLM. Multimodal handling adds a vision model for images and Whisper for audio. And a contextual bandit, LinUCB, learns online which pathway to use, from the cost and quality of every request. The key idea is that the router decides which of these to switch on.");
  const A5 = [
    ["GenAI", "Open-weight LLMs at small, medium and large tiers; a different-family verifier", MINT],
    ["RAG", "Dense retrieval over a 2,490-passage HotpotQA corpus; grounding checked after", YEL],
    ["Agentic tool use", "Calculator, units, dates and sandboxed program-aided Python", RED],
    ["Multimodal", "Gemma vision for images, Whisper speech-to-text for audio", COB],
    ["Online learning", "LinUCB contextual bandit: reward = quality - cost - latency", MINT],
  ];
  A5.forEach(([h, b, c], i) => {
    const row = i < 3 ? 0 : 1, col = i < 3 ? i : i - 3;
    const w = row ? 4.3 : 2.8, x = row ? 0.5 + col * 4.6 : 0.5 + col * 3.05, y = 1.45 + row * 1.85;
    card(s, x, y, w, 1.7);
    badge(s, i + 1, x + 0.18, y + 0.16, 0.36, c, c === COB ? WHITE : INK);
    txt(s, h, x + 0.68, y + 0.15, w - 0.8, 0.38, { fontSize: 13, fontFace: HF, valign: "middle" });
    txt(s, b, x + 0.2, y + 0.7, w - 0.4, 0.95, { fontSize: 13, color: MUTE });
  });
});
add(3, () => {
  const s = content(3, "04 · AI-powered components", "Eight components, each with a job", "Each AI-powered component has one job. The complexity estimator turns text into difficulty, risk and need signals using embeddings and logistic heads. The policy picks pathways with a bandit. The retriever finds evidence. The Python math tool lets an LLM write code that runs in a sandbox. Vision and audio nodes handle other modalities. The verifier is a different model family, to avoid a model marking its own homework. The confidence module blends signals into a calibrated score.");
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
  shadow(s, 0.5, 1.45, 9, 3.6);
  const tr = [[th("Component"), th("AI technique"), th("Model or method")]].concat(rows.map(([a, b, c]) => [td(a, { bold: true }), td(b, { color: MUTE }), td(c, { color: COB, bold: true })]));
  s.addTable(tr, tblOpts({ x: 0.5, y: 1.45, w: 9, colW: [2.6, 3.6, 2.8], rowH: 0.4, fontSize: 13, objectName: nm("table") }));
});

// ======================================================================
// 05 IMPACT & DEMO SUMMARY
// ======================================================================
function modeChart(s, x, y, w, h, title, valueFn, fmt) {
  const DONE = MODE_ORDER.filter((m) => ov(m)); // fixed_ensemble is not run, so it never shows as 0
  const labels = DONE.map((m) => MODE_LABEL[m]);
  const values = DONE.map((m) => { const v = valueFn(ov(m)); return v == null ? 0 : v; });
  s.addChart(pres.charts.BAR, [{ name: title, labels, values }], Object.assign(chartBase(), {
    x, y, w, h, barDir: "col", chartColors: [RED, YEL, YEL, YEL, YEL], title,
    dataLabelFormatCode: fmt, valAxisLabelFormatCode: fmt, showLegend: false, objectName: nm("chart"),
  }));
}
add(4, () => {
  const s = content(4, "05 · Expected impact", "Adaptive routing against the best fixed pipeline", "Two kinds of evidence. The left tile is live: on the paired held-out questions, the full NeuroRoute system, with verification and tools, beats the always-large pipeline on accuracy. It costs more per query there, because every high-risk question gets verified, and the charts below show that honestly. The middle and right tiles come from a trace-driven replay over recorded outcomes on all 100 test items: run as a cheap-first cascade, the same trained router matches the large model's accuracy at lower cost, or trades two points for a much larger saving.");
  const accTxt = H.acc == null ? null : (H.acc >= 0 ? "+" : "-") + Math.abs(H.acc).toFixed(1) + " pts";
  tile(s, 0.5, 1.4, 2.8, 1.1, accTxt, `accuracy vs fixed large (live, n=${A ? A.n : "?"})`, { fill: YEL });
  if (RP && RP.eq) tile(s, 3.55, 1.4, 2.8, 1.1, "-" + red(RP.fl.avg_cost_usd, RP.eq.overall.avg_cost_usd).toFixed(0) + "%", `cost at equal accuracy (replay, n=${RP.n})`, { fill: MINT });
  else tile(s, 3.55, 1.4, 2.8, 1.1, null, "cost at equal accuracy (replay)");
  if (RP && RP.lo) tile(s, 6.6, 1.4, 2.8, 1.1, "-" + red(RP.fl.avg_cost_usd, RP.lo.overall.avg_cost_usd).toFixed(0) + "%", `cost for ${(100 * (RP.lo.overall.accuracy - RP.fl.accuracy)).toFixed(0)} pts (replay, τ=${RP.lo.threshold.toFixed(2)})`, { fill: MINT });
  else tile(s, 6.6, 1.4, 2.8, 1.1, null, "cheapest operating point (replay)");
  card(s, 0.5, 2.7, 4.3, 2.35); card(s, 5.1, 2.7, 4.3, 2.35);
  modeChart(s, 0.58, 2.76, 4.14, 2.23, "Accuracy (%)", (o) => Math.round(1000 * o.accuracy) / 10, '0"%"');
  modeChart(s, 5.18, 2.76, 4.14, 2.23, "Avg cost per 1,000 queries ($)", (o) => Math.round(o.avg_cost_usd * 1e6) / 1e3, '"$"0.00');
});
add(4, () => {
  const s = content(4, "05 · Benchmark evidence", "Accuracy, cost and routing, measured", "These figures come from the benchmark harness on the held-out test split. The large chart is the Pareto view of accuracy against cost: the goal is to sit up and to the left of the fixed pipelines. The two smaller charts show accuracy by category, and the replay cost/accuracy frontier as the confidence threshold is swept. We also generate accuracy against latency and a latency box plot, which are in the repo and the dashboard.");
  picture(s, FIG("accuracy_vs_cost.png"), 0.5, 1.4, 5.5, 3.09, "Figure pending: accuracy_vs_cost.png");
  picture(s, FIG("accuracy_by_category.png"), 6.3, 1.4, 3.1, 1.74, "Figure pending: accuracy_by_category.png");
  picture(s, FIG("replay_frontier.png"), 6.3, 3.35, 3.1, 1.74, "Figure pending: replay_frontier.png");
  boxText(s, "Accuracy against cost: up and to the left is better", 0.5, 4.72, 5.5, 0.34, { fill: YEL, fontFace: MF, bold: true, fontSize: 11, d: 0.06, lw: 2.5, name: "caption" });
});
add(4, () => {
  const s = content(4, "05 · Differentiators", "What makes NeuroRoute different", "Four things set this apart. First, it designs a graph per input instead of picking one model from a list. Second, it is self-optimizing: a bandit learns from the cost and quality feedback of every request. Third, it is budget-aware and stops early, so it does not burn compute on easy questions or loop forever on hard ones. Fourth, every decision and every dollar is visible: a full trace with per-node latency, tokens and cost.");
  [
    ["Designs a graph, not a model pick", "Models, retrieval, tools and verifiers are composed per input as a parallel DAG.", RED],
    ["Learns from its own outcomes", "LinUCB updates online from reward = quality - cost - latency.", COB],
    ["Budget-aware early stopping", "Stops at calibrated confidence, budget spent, or no more capable path.", MINT],
    ["Transparent by construction", "Per-node latency, tokens and cost, plus a confidence breakdown, for every answer.", YEL],
  ].forEach(([h, b, c], i) => {
    const x = 0.5 + (i % 2) * 4.6, y = 1.45 + Math.floor(i / 2) * 1.8;
    card(s, x, y, 4.3, 1.65);
    badge(s, i + 1, x + 0.18, y + 0.18, 0.44, c, c === COB ? WHITE : INK);
    txt(s, h, x + 0.78, y + 0.14, 3.4, 0.54, { fontSize: 13, fontFace: HF, valign: "middle" });
    txt(s, b, x + 0.2, y + 0.82, 3.9, 0.78, { fontSize: 13, color: MUTE });
  });
});
add(4, () => {
  const s = content(4, "05 · Demo flow", "Seven steps through the dashboard", "The demo walks through seven moves. One: an easy query, which should take the small model only. Two: a math word problem, which routes to the program-aided tool. Three: a multi-hop question, which uses RAG. Four: a medical dosage question, which is high risk and goes through a verified pathway, shown on the right. Five: switch on compare mode to run the same query through a fixed pipeline side by side. Six: open the benchmark tab. Seven: open the router-brain tab to see what the bandit has learned.");
  const steps = [
    ["Easy query", "small model, no extras"], ["Math word problem", "routes to a tool"], ["Multi-hop question", "retrieval (RAG)"],
    ["Medical question", "verified pathway"], ["Compare mode", "fixed vs NeuroRoute"], ["Benchmark tab", "accuracy, cost, latency"], ["Router-brain tab", "what the bandit learned"],
  ];
  steps.forEach(([a, b], i) => {
    const y = 1.42 + i * 0.52;
    card(s, 0.5, y, 4.4, 0.4, { d: 0.05, lw: 2.5, fill: i < 4 ? WHITE : YEL });
    badge(s, i + 1, 0.57, y + 0.03, 0.34, i < 4 ? MINT : RED);
    txt(s, [{ text: a, options: { bold: true, color: INK } }, { text: "   " + b, options: { color: MUTE } }], 1.05, y, 3.8, 0.4, { fontSize: 12, valign: "middle" });
  });
  picture(s, ASSET("playground_medical"), 5.1, 1.42, 4.3, 4.3 * 1010 / 1440, "Screenshot missing: playground_medical");
  boxText(s, "High-risk medical query: verified_large, confidence 0.95", 5.1, 4.62, 4.3, 0.42, { fill: WHITE, bold: true, fontSize: 11, d: 0.06, lw: 2.5, name: "caption" });
  sticker(s, "High risk", 8.2, 1.15, 1.15, 0.3, RED, -4, { fontSize: 10 });
});
add(4, () => {
  const s = content(4, "05 · Demo screens", "Tool use, benchmark and the router's brain", "Here are the other views. On the left, the math word problem routed to the tool pathway, with a program-aided Python node running in parallel with a large model and an aggregator choosing the answer. In the middle, the benchmark tab, which explores accuracy, cost and latency per pipeline. On the right, the router-brain tab, which shows what the bandit has learned about each pathway.");
  [["playground_math", "Math: tool pathway, confidence 0.92"], ["tab_benchmark", "Benchmark tab"], ["tab_router", "Router-brain tab"]].forEach(([k, cap], i) => {
    const x = 0.5 + i * 3.1, w = 2.8, h = w * (k.startsWith("playground") ? 1010 / 1440 : 1000 / 1440);
    const ok = SCREENS[k] && SCREENS[k].ok;
    if (ok) picture(s, ASSET(k), x, 1.5, w, h, "");
    else placeholderBox(s, x, 1.5, w, 1.96, "Screenshot pending: " + k + ".png (recapture with results loaded)");
    txt(s, cap, x, 3.62, w, 0.4, { fontSize: 11, bold: true });
  });
  ["Query", "Estimate", "Plan", "Execute", "Confidence", "Answer + trace"].forEach((f, i, a) => {
    const w = 1.2, g = 0.32, x = 0.5 + i * (w + g);
    chip(s, f, x, 4.3, w, 0.55, { fill: i === a.length - 1 ? MINT : YEL, fontSize: 11 });
    if (i < a.length - 1) arrow(s, x + w + 0.1, 4.575, x + w + g - 0.02, 4.575);
  });
});
// links
add(4, () => {
  const s = content(4, "05 · Links", "Links and resources", "Where to find the project. The repository holds the code, the benchmark harness and the results files. A link to the demo video and to a live demo will appear here once they are published; until then those buttons show a coming-soon sticker.");
  const L = [
    ["Repo", "Source code and results", LINKS.repo, YEL],
    ["Video", "Demo walkthrough", LINKS.video, MINT],
    ["Live demo", "Try the dashboard", LINKS.demo, WHITE],
  ];
  L.forEach(([name, sub, url, c], i) => {
    const x = 0.5 + i * 3.05, y = 1.6, w = 2.85, h = 2.3;
    if (url) {
      const shown = url.replace(/^https?:\/\//, "");
      const slash = shown.indexOf("/");
      const urlTxt = shown.length > 26 && slash > 0 ? shown.slice(0, slash + 1) + "\n" + shown.slice(slash + 1) : shown;
      boxText(s, [
        { text: name.toUpperCase(), options: { fontFace: MF, bold: true, fontSize: 12, breakLine: true } },
        { text: sub, options: { fontFace: HF, fontSize: 16, breakLine: true } },
        { text: urlTxt, options: { fontFace: MF, bold: true, fontSize: 10, breakLine: true } },
        { text: "OPEN \u2192", options: { fontFace: MF, bold: true, fontSize: 14 } },
      ], x, y, w, h, { fill: c, align: "left", margin: 0.2, paraSpaceAfter: 6, link: { url, tooltip: "Open " + name }, name: "linkbtn" });
    } else {
      boxText(s, [
        { text: name.toUpperCase(), options: { fontFace: MF, bold: true, fontSize: 12, breakLine: true } },
        { text: sub, options: { fontFace: HF, fontSize: 16 } },
      ], x, y, w, h, { fill: WHITE, align: "left", valign: "top", margin: 0.2, dash: "dash", name: "linkbtn" });
      sticker(s, "Link coming soon", x + 0.3, y + 1.35, 2.25, 0.5, RED, -5, { fontSize: 12 });
    }
  });
  boxText(s, "\u2630 BACK TO AGENDA", 0.5, 4.4, 2.6, 0.4, { fill: INK, color: YEL, fontFace: MF, bold: true, fontSize: 12, margin: 0, link: jump(AGENDA_NO, "Back to the agenda"), name: "agendabtn" });
});

// ======================================================================
// AI-TRACK CHECKLIST
// ======================================================================
add(5, () => {
  const s = content(5, "AI checklist · models, provider, hardware", "Models used, and where they run", "This is the model inventory. Small is ALLaM-2-7B, medium is gpt-oss-20b, large is gpt-oss-120b and the verifier is Qwen3.8-27B, all on Groq's free tier. Vision is Gemma-4-31B through OpenRouter's free tier. Speech to text is Whisper-large-v3-turbo on Groq. Embeddings are bge-small-en-v1.5, run locally. For hardware: no GPU. The development machine is CPU-only with 16 GB of RAM. LLM inference happens on Groq's LPU cloud, and embeddings and FAISS run on the CPU. We did no LLM fine-tuning.");
  const rows = [
    ["Small LLM", "ALLaM-2-7B", "Groq (free tier)"],
    ["Medium LLM", "gpt-oss-20b", "Groq (free tier)"],
    ["Large LLM", "gpt-oss-120b", "Groq (free tier)"],
    ["Verifier", "Qwen3.8-27B", "Groq (free tier)"],
    ["Vision", "Gemma-4-31B", "OpenRouter (free)"],
    ["Speech to text", "Whisper-large-v3-turbo", "Groq"],
    ["Embeddings", "bge-small-en-v1.5", "Local, fastembed (ONNX)"],
  ];
  shadow(s, 0.5, 1.4, 9, 2.72);
  const tr = [[th("Role"), th("Model"), th("Provider")]].concat(rows.map(([a, b, c]) => [td(a, { color: MUTE, bold: true }), td(b, { bold: true, color: COB }), td(c)]));
  s.addTable(tr, tblOpts({ x: 0.5, y: 1.4, w: 9, colW: [2.2, 3.5, 3.3], rowH: 0.34, fontSize: 13, objectName: nm("table") }));
  [["GPU", "None"], ["Dev machine", "CPU only, 16 GB RAM"], ["LLM inference", "Groq LPU cloud"], ["Embeddings + FAISS", "CPU"]].forEach(([k, v], i) => {
    const x = 0.5 + i * 2.3;
    card(s, x, 4.38, 2.1, 0.66, { fill: i % 2 ? MINT : YEL, lw: 2.5 });
    label(s, k, x + 0.1, 4.42, 1.95, 0.2, { fontSize: 10, color: INK });
    txt(s, v, x + 0.1, 4.64, 1.95, 0.32, { fontSize: 12, bold: true, valign: "middle" });
  });
});
add(5, () => {
  const t = TRAIN || {};
  const s = content(5, "AI checklist · datasets, fine-tuning, training time", "Datasets and what we trained", "Datasets: GSM8K for math word problems, MMLU for general and high-stakes multiple choice, HotpotQA for multi-hop questions and as the retrieval corpus, and a hand-written set of simple queries. The split is 40 percent train, 60 percent test, and every reported number is from the test side. We did not fine-tune any LLM. We trained three small things: the LinUCB router, the logistic heads of the complexity estimator, and the confidence calibrator. Training works by running several pathways per training item, grading them against ground truth, and fitting from that. The tiles show measured training figures from our training summary file.");
  label(s, "Datasets", 0.5, 1.38, 4, 0.28);
  [["GSM8K", "math word problems"], ["MMLU", "general and high-risk multiple choice"], ["HotpotQA", "multi-hop questions + RAG corpus"], ["Simple set", "hand-written easy queries"]].forEach(([a, b], i) => {
    const y = 1.72 + i * 0.66;
    card(s, 0.5, y, 4.3, 0.56, { lw: 2.5 });
    txt(s, a, 0.65, y, 1.35, 0.56, { fontSize: 12, fontFace: HF, color: COB, valign: "middle" });
    txt(s, b, 2.0, y, 2.75, 0.56, { fontSize: 12, bold: true, valign: "middle" });
  });
  card(s, 0.5, 4.5, 4.3, 0.5, { fill: MINT, lw: 2.5 });
  txt(s, "Split: 40% train, 60% test; all results on test", 0.65, 4.5, 4.1, 0.5, { fontSize: 12, bold: true, valign: "middle" });
  label(s, "No LLM fine-tuning. We trained:", 5.1, 1.38, 4.4, 0.28);
  ["LinUCB router (per-pathway ridge models)", "Estimator logistic heads (difficulty, retrieval)", "Confidence calibrator (logistic)"].forEach((a, i) => {
    badge(s, i + 1, 5.1, 1.75 + i * 0.4, 0.32, [YEL, MINT, RED][i]);
    txt(s, a, 5.52, 1.75 + i * 0.4, 4.0, 0.32, { fontSize: 12, bold: true, valign: "middle" });
  });
  [[num(t.train_items), "training items"], [num(t.pathway_runs), "counterfactual pathway runs"], [secs(t.exploration_seconds), "exploration time"], [secs(t.fit_seconds), "model fitting time"]].forEach(([v, l], i) =>
    tile(s, 5.1 + (i % 2) * 2.25, 3.05 + Math.floor(i / 2) * 1.02, 2.1, 0.95, v === PENDING ? null : v, l, { vs: 22, ls: 11, fill: i % 3 === 0 ? YEL : MINT }));
});
add(5, () => {
  const s = content(5, "AI checklist · embeddings, vector DB, pipelines", "Embeddings, vector index and pipelines", "Embedding details: bge-small-en-v1.5, 384 dimensions, run on CPU through ONNX, with a FAISS flat inner-product index. The corpus is HotpotQA distractor paragraphs, with the passage count and build time read from our index metadata file. Below are the three pipelines. RAG: embed the query, retrieve the top four passages, answer with a medium or large model, then check how well the answer is grounded. Agent: the estimator picks a tool, which runs deterministically or as sandboxed Python, and an LLM cross-checks it. Multimodal: images are described by Gemma, audio is transcribed by Whisper, and the result enters any pathway.");
  const em = (META.embed_model || "bge-small-en-v1.5").replace("BAAI/", "");
  const tiles = [[em.split("-en")[0], "embedding" + (em.includes("-en") ? " en" + em.split("-en")[1] : ""), 15], [META.dim ? META.dim + "-d" : null, "dimension", 22], ["IndexFlatIP", "FAISS index type", 12], [num(META.n_passages), "passages indexed", 22], [META.build_seconds != null ? secs(META.build_seconds) : null, "index build time", 22]];
  tiles.forEach(([v, l, vs], i) => tile(s, 0.5 + i * 1.8, 1.4, 1.7, 1.0, v === PENDING ? null : v, l, { vs, ls: 11, fill: i % 2 ? MINT : YEL }));
  [
    ["RAG", COB, WHITE, ["Query", "Embed (CPU)", "FAISS top 4", "Medium or large LLM", "Grounding check"]],
    ["Agent", YEL, INK, ["Estimator tool hint", "Calculator, units, dates", "Python sandbox", "LLM cross-check", "Aggregator"]],
    ["Multimodal", MINT, INK, ["Image or audio", "Gemma or Whisper", "Text for the plan", "Any pathway", "Answer"]],
  ].forEach(([h, c, fg, ch], r) => {
    const y = 2.68 + r * 0.8;
    boxText(s, h, 0.5, y, 1.3, 0.6, { fill: c, color: fg, fontFace: HF, fontSize: 12, margin: 0, name: "pipelabel" });
    ch.forEach((t, i) => {
      const w = 1.3, g = 0.22, x = 1.98 + i * (w + g);
      chip(s, t, x, y, w, 0.6, { fontSize: 10 });
      if (i < ch.length - 1) arrow(s, x + w + 0.09, y + 0.3, x + w + g - 0.01, y + 0.3, { width: 2 });
    });
  });
});
add(5, () => {
  const sc = Array.isArray(SCEN) ? SCEN : [];
  const labels = sc.length ? sc.map((r) => r.name) : ["Easy", "Moderate", "High-risk"];
  const s = content(5, "AI checklist · tokens and end-to-end latency", "Token usage and latency, measured", "Token usage for representative scenarios, easy, moderate (retrieval and math) and high-risk, taken from real traces: the pathway each took, tokens in and out, end-to-end latency, cost and final confidence. Underneath, the end-to-end latency per pipeline on the test split: p50 and p95 in milliseconds. Cells marked pending will fill in when the final runs are saved, because this deck reads straight from the results files.");
  const rows = [[th("Scenario"), th("Pathway"), th("Tokens in"), th("Tokens out"), th("Total"), th("Latency"), th("Cost"), th("Conf.")]];
  labels.forEach((lab, i) => {
    const r = sc[i];
    if (!r) { rows.push([td(lab, { bold: true }), pendCell(PENDING), pendCell(PENDING), pendCell(PENDING), pendCell(PENDING), pendCell(PENDING), pendCell(PENDING), pendCell(PENDING)]); return; }
    rows.push([td(lab, { bold: true }), td((r.pathways || []).join(" > "), { fontSize: 10, color: COB, bold: true }), td(num(r.tokens_in)), td(num(r.tokens_out)), td(num(r.total_tokens)), td(ms(r.latency_ms)), td(usd(r.cost_usd, 6)), td(r.confidence == null ? PENDING : Number(r.confidence).toFixed(2))]);
  });
  shadow(s, 0.5, 1.35, 9, 1.9);
  s.addTable(rows, tblOpts({ x: 0.5, y: 1.35, w: 9, colW: [2.6, 2.1, 0.75, 0.75, 0.65, 0.75, 0.9, 0.5], rowH: [0.4, 0.3, 0.42, 0.42, 0.3], fontSize: 10, margin: [0.02, 0.06, 0.02, 0.06], objectName: nm("table") }));
  const DONE = MODE_ORDER.filter((m) => ov(m));
  const labs = DONE.map((m) => MODE_LABEL[m]);
  const series = [
    { name: "p50 (ms)", labels: labs, values: DONE.map((m) => Math.round(ov(m).p50_latency_ms)) },
    { name: "p95 (ms)", labels: labs, values: DONE.map((m) => Math.round(ov(m).p95_latency_ms)) },
  ];
  card(s, 0.5, 3.55, 9, 1.5);
  s.addChart(pres.charts.BAR, series, Object.assign(chartBase(), {
    x: 0.58, y: 3.6, w: 8.84, h: 1.4, barDir: "col", barGrouping: "clustered", chartColors: [COB, RED],
    title: "End-to-end latency by pipeline (ms)", valAxisMajorUnit: 2500, dataLabelFormatCode: "0", valAxisLabelFormatCode: "0",
    showLegend: true, legendPos: "r", legendColor: INK, legendFontSize: 10, legendFontFace: BF, objectName: nm("chart"),
  }));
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
  // rebuild the zip without directory entries (some cloud services reject them) and strip run-level
  // link styling (underline, broken rIdundefined refs from text-run arrays) so the shape-level
  // slide jumps / URLs keep the designed text colours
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
  ["accuracy_vs_cost", "accuracy_by_category", "pathway_distribution"].forEach((f) => { if (!fs.existsSync(FIG(f + ".png"))) missing.push("figure:" + f); });
  Object.keys(SCREENS).forEach((k) => { if (!SCREENS[k].ok) missing.push("screenshot:" + k); });
  console.log("Wrote " + OUT + "  (" + n + " shapes, " + PLAN.length + " slides; section starts " + SLIDE_OF.join(",") + "; agenda " + AGENDA_NO + ")");
  console.log("Pending at build time: " + (missing.join(", ") || "nothing"));
})();
