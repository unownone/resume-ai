#!/usr/bin/env python3
"""Reproduce native Word reviewed-leading metrics from bundled immutable fonts.
Run from any directory. Default checks the existing table; --write regenerates.
Requires fontTools (same dependency as the native transfer test pipeline).
"""
import argparse
import hashlib
import json
from pathlib import Path

from fontTools.pens.boundsPen import BoundsPen
from fontTools.ttLib import TTFont

root = Path(__file__).resolve().parent.parent
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--write", action="store_true")
args = parser.parse_args()
pinned = json.loads((root / "packages/fonts/pinned.json").read_text())
portable = json.loads((root / "packages/fonts/portable-bundled.json").read_text())
all_faces = {**pinned, **{name: value["faces"] for name, value in portable.items()}}
historical = json.loads((root / "packages/fonts/source-font-versions.json").read_text())
for record in historical["records"]:
    if record["kind"] != "historical":
        continue
    alias = record["fontFamily"] + " (" + record["version"] + ")"
    stem = record["fontFamily"].replace(" ", "").lower() + "-" + record["version"].replace(".", "")
    name = stem + "-" + record["style"] + "-" + str(record["weight"]) + "-" + record["sha256"][:12] + ".ttf"
    all_faces.setdefault(alias, []).append({"asset": "/fonts/historical/" + name, "sha256": record["sha256"], "style": record["style"], "weight": record["weight"]})
out = {}
for family, faces in sorted(all_faces.items()):
    out[family] = {}
    for face in faces:
        if face["weight"] not in (400, 700) or face["style"] not in ("normal", "italic"):
            continue
        asset = root / ("public" + face["asset"])
        data = asset.read_bytes()
        if hashlib.sha256(data).hexdigest() != face["sha256"]:
            raise ValueError(f"Unverified font: {asset}")
        with TTFont(asset) as font:
            em = font["head"].unitsPerEm
            hhea = font["hhea"]
            if hhea.lineGap:
                raise ValueError(f"Unsupported nonzero line gap: {asset}")
            glyphset = font.getGlyphSet()
            cmap = font.getBestCmap()
            glyphs = {}
            for cp in [*range(32, 127), *range(160, 256), *range(0x2010, 0x2028)]:
                name = cmap.get(cp)
                if not name:
                    continue
                pen = BoundsPen(glyphset)
                glyphset[name].draw(pen)
                lo, hi = (0, 0) if not pen.bounds else (pen.bounds[1], pen.bounds[3])
                glyphs[chr(cp)] = [round(font["hmtx"][name][0]), int(lo // 1), int(-(-hi // 1))]
            out[family][face["style"] + "-" + str(face["weight"])] = {
                "sha256": face["sha256"],
                "em": em,
                "ascent": hhea.ascent,
                "descent": -hhea.descent,
                "underlineDepth": max(0, -font["post"].underlinePosition) + max(0, font["post"].underlineThickness),
                "glyphs": glyphs,
            }
table = root / "packages/word/native-face-metrics.json"
rendered = json.dumps(out, separators=(",", ":"), ensure_ascii=True) + "\n"
if args.write:
    table.write_text(rendered)
elif table.read_text() != rendered:
    raise SystemExit("Native Word metric data does not match pinned font bytes")
print(f"Verified {sum(len(v) for v in out.values())} native Word static font faces")
