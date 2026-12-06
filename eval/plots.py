"""Figures from eval/results/<tag>/summary.json. Usage: python -m eval.plots --tag NAME"""
from __future__ import annotations

import argparse
import json
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
import numpy as np  # noqa: E402

from eval.summarize import MODE_ORDER, RESULTS, load_rows  # noqa: E402

BRAND = "#6D28D9"
GREYS = {"fixed_small": "#9CA3AF", "fixed_large": "#4B5563", "fixed_rag": "#6B7280", "fixed_ensemble": "#D1D5DB"}
LABELS = {"adaptive": "NeuroRoute", "adaptive_eco": "NeuroRoute (eco)", "fixed_small": "Fixed small", "fixed_large": "Fixed large",
          "fixed_rag": "Fixed RAG", "fixed_ensemble": "Fixed ensemble"}
FS = (16, 9)


def col(m):
    return BRAND if m == "adaptive" else "#A78BFA" if m == "adaptive_eco" else GREYS.get(m, "#9CA3AF")


def style():
    plt.rcParams.update({"font.size": 16, "axes.titlesize": 22, "axes.labelsize": 17, "axes.spines.top": False,
                         "axes.spines.right": False, "axes.grid": True, "grid.alpha": 0.25,
                         "font.family": "DejaVu Sans"})


def _save(fig, path):
    fig.tight_layout()
    fig.savefig(path, dpi=200)
    plt.close(fig)
    return path


def scatter(summary, xkey, xlabel, title, path):
    fig, ax = plt.subplots(figsize=FS)
    for m, s in summary["modes"].items():
        o = s["overall"]
        x, y = o[xkey], 100 * o["accuracy"]
        big = m == "adaptive"
        ax.scatter(x, y, s=700 if big else 350, color=col(m), edgecolor="black" if big else "none",
                   linewidth=2, zorder=3)
        ax.annotate(LABELS[m], (x, y), textcoords="offset points", xytext=(14, 10),
                    fontsize=18 if big else 15, fontweight="bold" if big else "normal",
                    color=BRAND if big else "#374151")
    ax.set_xlabel(xlabel)
    ax.set_ylabel("Accuracy (%)")
    ax.set_title(title, loc="left", fontweight="bold")
    ax.margins(0.15)
    return _save(fig, path)


def bars_category(summary, path):
    modes = list(summary["modes"])
    cats = sorted({c for s in summary["modes"].values() for c in s["per_category"]})
    fig, ax = plt.subplots(figsize=FS)
    w = 0.8 / len(modes)
    for k, m in enumerate(modes):
        vals = [100 * summary["modes"][m]["per_category"].get(c, {}).get("accuracy", 0) for c in cats]
        ax.bar(np.arange(len(cats)) + k * w - 0.4 + w / 2, vals, w, label=LABELS[m], color=col(m),
               edgecolor="black" if m == "adaptive" else "none")
    ax.set_xticks(range(len(cats)))
    ax.set_xticklabels(cats)
    ax.set_ylabel("Accuracy (%)")
    ax.set_ylim(0, 105)
    ax.set_title("Accuracy by category", loc="left", fontweight="bold")
    ax.legend(ncol=len(modes), loc="upper center", bbox_to_anchor=(0.5, -0.08), frameon=False)
    return _save(fig, path)


def pathway_dist(summary, path):
    pc = summary["modes"].get("adaptive", {}).get("pathway_counts", {})
    fig, ax = plt.subplots(figsize=FS)
    if pc:
        names = list(pc)[::-1]
        vals = [pc[n] for n in names]
        ax.barh(names, vals, color=BRAND)
        for i, v in enumerate(vals):
            ax.text(v, i, f" {v}", va="center", fontsize=15)
    ax.set_xlabel("Times chosen (per attempt)")
    ax.set_title("NeuroRoute pathway distribution", loc="left", fontweight="bold")
    ax.grid(axis="y", alpha=0)
    return _save(fig, path)


def latency_box(tag, summary, path):
    modes = list(summary["modes"])
    data = [[r.get("latency_ms", 0) / 1000 for r in load_rows(RESULTS / tag / f"{m}.jsonl")] for m in modes]
    fig, ax = plt.subplots(figsize=FS)
    bp = ax.boxplot(data, patch_artist=True, showfliers=True, widths=0.6,
                    medianprops={"color": "black", "linewidth": 2})
    for patch, m in zip(bp["boxes"], modes):
        patch.set_facecolor(col(m))
    ax.set_xticklabels([LABELS[m] for m in modes])
    ax.set_ylabel("Latency (s)")
    ax.set_title("Latency distribution", loc="left", fontweight="bold")
    return _save(fig, path)


def make_plots(tag: str) -> list[Path]:
    style()
    summary = json.loads((RESULTS / tag / "summary.json").read_text(encoding="utf-8"))
    fig_dir = RESULTS / tag / "figures"
    fig_dir.mkdir(parents=True, exist_ok=True)
    return [
        scatter(summary, "avg_cost_usd", "Average cost per query (USD)", "Accuracy vs cost", fig_dir / "accuracy_vs_cost.png"),
        scatter(summary, "avg_latency_ms", "Average latency per query (ms)", "Accuracy vs latency", fig_dir / "accuracy_vs_latency.png"),
        bars_category(summary, fig_dir / "accuracy_by_category.png"),
        pathway_dist(summary, fig_dir / "pathway_distribution.png"),
        latency_box(tag, summary, fig_dir / "latency_boxplot.png"),
    ]


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--tag", required=True)
    for p in make_plots(ap.parse_args().tag):
        print(p)
