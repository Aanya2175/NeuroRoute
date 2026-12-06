"""Drive the live dashboard with Playwright and save screenshots (also used for README images)."""
import asyncio, sys
from pathlib import Path
from playwright.async_api import async_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8000"
OUT = Path(__file__).parent / "screens"
OUT.mkdir(exist_ok=True)

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(channel="chrome")
        pg = await b.new_page(viewport={"width": 1440, "height": 1000})
        errs = []
        pg.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
        pg.on("pageerror", lambda e: errs.append(str(e)))
        await pg.goto(URL)
        await pg.wait_for_timeout(1500)
        for label, name in [("High-risk: medical", "medical"), ("Math word problem", "math")]:
            await pg.get_by_role("button", name=label).click()
            await pg.click("#run-btn")
            await pg.wait_for_selector("#run-btn", timeout=90000)
            await pg.wait_for_timeout(800)
            await pg.screenshot(path=str(OUT / f"playground_{name}.png"), full_page=True)
        for tab in ["Benchmark", "Router brain", "System"]:
            try:
                await pg.get_by_role("button", name=tab).first.click()
                await pg.wait_for_timeout(1200)
                await pg.screenshot(path=str(OUT / f"tab_{tab.split()[0].lower()}.png"), full_page=True)
            except Exception as e:
                errs.append(f"tab {tab}: {e}")
        print("errors:", errs[:10])
        await b.close()

asyncio.run(main())
