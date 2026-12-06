"""Dark, deck-matched versions of the two benchmark figures (black background, one green accent)."""
import json
from pathlib import Path
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt

ROOT = Path(__file__).resolve().parent.parent
R = ROOT / "eval" / "results"
OUT = Path(__file__).resolve().parent / "assets"
OUT.mkdir(exist_ok=True)
BG, FG, GREY, LINE, ACC = "#0A0A0A", "#EDEDED", "#8A8A8F", "#2A2A2E", "#3DD68C"
LAB = {"fixed_small": "Fixed small", "fixed_large": "Fixed large", "fixed_rag": "Fixed RAG + medium"}
plt.rcParams.update({"font.family": "Arial", "text.color": FG, "axes.labelcolor": GREY, "xtick.color": GREY,
                     "ytick.color": GREY, "axes.edgecolor": LINE, "font.size": 15})


def frame(ax, fig):
    fig.subplots_adjust(left=0.08, right=0.97, top=0.95, bottom=0.13)
    fig.patch.set_facecolor(BG); ax.set_facecolor(BG)
    ax.grid(color=LINE, lw=0.8); ax.spines[["top", "right"]].set_visible(False)


modes = json.loads((R / "summary.json").read_text(encoding="utf-8"))["modes"]
fig, ax = plt.subplots(figsize=(12, 6.75)); frame(ax, fig)
for m, lab in LAB.items():
    o = modes[m]["overall"]
    ax.scatter(o["avg_cost_usd"] * 1e6, 100 * o["accuracy"], s=160, color=GREY, zorder=3)
    ax.annotate(lab, (o["avg_cost_usd"] * 1e6, 100 * o["accuracy"]), xytext=(10, -18), textcoords="offset points", color=GREY)
o = modes["adaptive"]["overall"]
ax.scatter(o["avg_cost_usd"] * 1e6, 100 * o["accuracy"], s=320, color=ACC, zorder=4)
ax.annotate("NeuroRoute", (o["avg_cost_usd"] * 1e6, 100 * o["accuracy"]), xytext=(-40, 14), textcoords="offset points",
            color=ACC, fontweight="bold")
ax.set_xlabel("Average cost per request (µ$)"); ax.set_ylabel("Accuracy (%)")
ax.set_xlim(0, 360); ax.set_ylim(55, 90)
fig.savefig(OUT / "dark_accuracy_vs_cost.png", dpi=200, facecolor=BG)

rp = json.loads((R / "main" / "replay.json").read_text(encoding="utf-8"))
fig, ax = plt.subplots(figsize=(12, 6.75)); frame(ax, fig)
xs = [p["overall"]["avg_cost_usd"] * 1e6 for p in rp["points"]]; ys = [100 * p["overall"]["accuracy"] for p in rp["points"]]
ax.plot(xs, ys, "-o", color=ACC, lw=2.5, ms=8, zorder=3, label="NeuroRoute, threshold swept")
for p, x, y in zip(rp["points"], xs, ys):
    if p["threshold"] in (0.5, 0.65):
        ax.annotate(f"τ={p['threshold']:.2f}", (x, y), xytext=(0, -24), textcoords="offset points", color=ACC, ha="center")
for m, lab in LAB.items():
    s = rp[m]
    ax.scatter(s["avg_cost_usd"] * 1e6, 100 * s["accuracy"], s=160, color=GREY, zorder=4)
    ax.annotate(lab, (s["avg_cost_usd"] * 1e6, 100 * s["accuracy"]), xytext=(0, -26 if m != "fixed_large" else 12),
                textcoords="offset points", color=GREY, ha="center")
ax.set_xlabel("Average cost per request (µ$)"); ax.set_ylabel("Accuracy (%)")
ax.set_xlim(0, 250); ax.set_ylim(55, 80)
ax.legend(loc="lower right", frameon=False, labelcolor=FG)
fig.savefig(OUT / "dark_replay_frontier.png", dpi=200, facecolor=BG)
print("ok")
