"""Record the demo video: drives the live dashboard with Playwright and overlays captions.

Usage: python demo/record_demo.py [http://localhost:8000]
Output: demo/video/neuroroute_demo.webm (and .mp4 if ffmpeg is available)
"""
import asyncio
import shutil
import subprocess
import sys
from pathlib import Path

from playwright.async_api import async_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8000"
OUT = Path(__file__).parent / "video"
W, H = 1440, 900

CAPTION_JS = """
(text) => {
  let el = document.getElementById('__cap');
  if (!el) {
    el = document.createElement('div'); el.id = '__cap';
    Object.assign(el.style, {position:'fixed', left:'50%', bottom:'28px', transform:'translateX(-50%)',
      maxWidth:'1100px', padding:'14px 22px', background:'rgba(8,10,14,0.92)', color:'#e8ecf3',
      font:'500 19px/1.45 Inter, Segoe UI, sans-serif', borderRadius:'12px', zIndex:99999,
      border:'1px solid rgba(110,231,183,0.45)', boxShadow:'0 8px 30px rgba(0,0,0,0.5)', textAlign:'center',
      transition:'opacity .3s'});
    document.body.appendChild(el);
  }
  el.style.opacity = text ? '1' : '0';
  el.innerHTML = text || '';
}
"""


async def caption(pg, text, hold=0):
    await pg.evaluate(CAPTION_JS, text)
    if hold:
        await pg.wait_for_timeout(hold)


async def run_example(pg, label, intro, outro, compare=False):
    await pg.wait_for_timeout(15000)  # let free-tier per-minute token windows refill
    await caption(pg, intro, 2500)
    await pg.get_by_role("button", name=label).click()
    if compare:
        sw = pg.get_by_role("switch")
        if (await sw.get_attribute("aria-checked")) != "true":
            await sw.click()
    await pg.wait_for_timeout(700)
    await pg.click("#run-btn")
    await pg.wait_for_timeout(400)
    await pg.wait_for_selector("#run-btn", timeout=300000)
    await pg.wait_for_timeout(1200)
    await pg.mouse.wheel(0, 380)
    await caption(pg, outro, 5200)
    await pg.mouse.wheel(0, -2000)
    if compare:
        await pg.get_by_role("switch").click()


async def main():
    OUT.mkdir(exist_ok=True)
    async with async_playwright() as p:
        b = await p.chromium.launch(channel="chrome")
        ctx = await b.new_context(viewport={"width": W, "height": H}, record_video_dir=str(OUT),
                                  record_video_size={"width": W, "height": H})
        pg = await ctx.new_page()
        await pg.goto(URL)
        await pg.wait_for_timeout(1500)
        await caption(pg, "<b>NeuroRoute</b>: a self-optimizing inference system. For every input it designs its own "
                          "compute pathway: which models, retrieval, tools and verification, and how much budget.", 6000)
        await run_example(pg, "Easy: greeting",
                          "1 · An easy request. The Complexity Estimator scores difficulty, risk, retrieval and tool need in milliseconds…",
                          "…and the planner (rule prior + learned bandit) picks a cheap pathway. The confidence check "
                          "decides whether to stop or escalate; the panel shows every signal.")
        await run_example(pg, "Math word problem",
                          "2 · A math word problem: high tool need.",
                          "The graph runs <b>program-aided math</b> (the LLM writes Python, which runs in a sandbox) in "
                          "parallel with an LLM cross-check. Agreement between them gives high confidence.")
        await run_example(pg, "Multi-hop (RAG)",
                          "3 · A multi-hop factual question: the estimator flags retrieval need.",
                          "<b>Dense retrieval</b> (bge-small + FAISS) feeds the model. Grounding of the answer in the "
                          "passages is one of the confidence signals.")
        await run_example(pg, "High-risk: medical",
                          "4 · A high-risk medical question. Risk ≥ 0.6 → policy requires independent verification.",
                          "The large model answers, and a <b>verifier from a different model family</b> checks it. "
                          "If confidence is low, NeuroRoute <b>escalates automatically</b>.")
        await run_example(pg, "Factual",
                          "5 · Compare mode: the same request through NeuroRoute and through a fixed large-model "
                          "pipeline, side by side.",
                          "Cost, latency, tokens and confidence for both pathways, side by side. When confidence is low, "
                          "NeuroRoute spends extra attempts; that trade-off is visible here.", compare=True)
        for tab, text in [("Benchmark", "6 · Held-out benchmark (GSM8K, MMLU incl. high-stakes subjects, HotpotQA, "
                                        "simple queries) vs three fixed pipelines: accuracy, cost, latency."),
                          ("Router brain", "7 · The self-optimizing router: a contextual bandit trained on outcomes "
                                           "and updated online from every request."),
                          ("System", "8 · Pluggable components and provider-agnostic model tiers: open-weight models on "
                                     "free tiers, with local fallbacks.")]:
            await pg.get_by_role("button", name=tab).first.click()
            await pg.wait_for_timeout(800)
            await caption(pg, text, 3500)
            await pg.mouse.wheel(0, 700)
            await pg.wait_for_timeout(3000)
            await pg.mouse.wheel(0, -3000)
        await caption(pg, "<b>NeuroRoute</b>: right-sized compute for every input. "
                          "Small when it can be, verified when it must be.", 5000)
        video = pg.video
        await ctx.close()
        await b.close()
        src = Path(await video.path())
        dst = OUT / "neuroroute_demo.webm"
        if dst.exists():
            dst.unlink()
        src.rename(dst)
        print("saved", dst)
        ff = shutil.which("ffmpeg")
        if not ff:
            try:
                import imageio_ffmpeg
                ff = imageio_ffmpeg.get_ffmpeg_exe()
            except ImportError:
                ff = None
        if ff:
            subprocess.run([ff, "-y", "-loglevel", "error", "-i", str(dst), "-c:v", "libx264", "-pix_fmt",
                            "yuv420p", "-crf", "22", str(OUT / "neuroroute_demo.mp4")], check=False)
            print("saved", OUT / "neuroroute_demo.mp4")


asyncio.run(main())
