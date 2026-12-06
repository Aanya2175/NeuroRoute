"""Crop dashboard screenshots for the deck and flag blank / empty-state captures.
Run from anywhere:  python deck/prep_assets.py     (needs Pillow)
Writes deck/assets/*.png and deck/assets/screens.json ({name: {ok, w, h}})."""
import json, pathlib
from PIL import Image, ImageStat

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / "demo" / "screens"
OUT = pathlib.Path(__file__).resolve().parent / "assets"
OUT.mkdir(exist_ok=True)
CROP_H = {"playground_medical": 1010, "playground_math": 1010}  # drop the empty lower area
FORCE_BAD = set()
info = {}
for name in ["playground_medical", "playground_math", "tab_benchmark", "tab_router"]:
    p = SRC / f"{name}.png"
    if not p.exists():
        info[name] = {"ok": False}
        continue
    im = Image.open(p).convert("RGB")
    if name in CROP_H:
        im = im.crop((0, 0, im.width, CROP_H[name]))
    stdev = max(ImageStat.Stat(im.convert("L")).stddev)
    ok = stdev > 12 and name not in FORCE_BAD
    im.save(OUT / f"{name}.png")
    info[name] = {"ok": bool(ok), "w": im.width, "h": im.height, "stddev": round(stdev, 1)}
(OUT / "screens.json").write_text(json.dumps(info, indent=2))
print(info)
