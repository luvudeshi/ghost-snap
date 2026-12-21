"""Outline the title glyphs (Big Shoulders Display Black, OFL) so the thumbnail can extrude them.

uv run --with fonttools --with brotli python thumb/make_title.py   (from web/)
"""
import json
from pathlib import Path

from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

F = Path("node_modules/@fontsource-variable/big-shoulders-display/files/big-shoulders-display-latin-wght-normal.woff2")
font = instantiateVariableFont(TTFont(F), {"wght": 900})
gs, cmap = font.getGlyphSet(), font.getBestCmap()
out = {"unitsPerEm": font["head"].unitsPerEm, "cap": font["OS/2"].sCapHeight, "glyphs": {}}
for ch in "GHOSTNAP":
    pen = SVGPathPen(gs)
    gs[cmap[ord(ch)]].draw(pen)
    out["glyphs"][ch] = {"d": pen.getCommands(), "adv": gs[cmap[ord(ch)]].width}
Path("thumb/title.json").write_text(json.dumps(out))
print(out["unitsPerEm"], out["cap"], {k: v["adv"] for k, v in out["glyphs"].items()})
