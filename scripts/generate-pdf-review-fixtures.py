"""Create local independent synthetic PDF fixtures using already pinned SIL OFL faces.

Requires PyMuPDF and fontTools. No remote downloads or real resume data.
Usage: python scripts/generate-pdf-review-fixtures.py /tmp/pdf-review-fixtures
"""
import hashlib
import json
import pathlib
import sys
import tempfile

import fitz
from fontTools.ttLib import TTFont

root = pathlib.Path(__file__).resolve().parents[1]
out = pathlib.Path(sys.argv[1]).resolve()
out.mkdir(parents=True, exist_ok=True)
manifest = json.loads((root / "packages/fonts/pinned.json").read_text())["Noto Sans"]
assert (root / "public/fonts/pinned/notosans-OFL.txt").is_file()

with tempfile.TemporaryDirectory() as tmp:
    fonts = {}
    for style, weight in [("normal", 400), ("normal", 700), ("italic", 400)]:
        face = next(f for f in manifest if f["style"] == style and f["weight"] == weight)
        src = root / "public" / face["asset"].lstrip("/")
        assert hashlib.sha256(src.read_bytes()).hexdigest() == face["sha256"], "Pinned font integrity"
        dest = pathlib.Path(tmp) / (style + str(weight) + ".ttf")
        with TTFont(src) as font:
            font.flavor = None
            font.save(dest)
        fonts[(style, weight)] = dest

    def page_with_fonts():
        doc = fitz.open()
        page = doc.new_page(width=612, height=792)
        for (style, weight), fontfile in fonts.items():
            page.insert_font(fontname="F" + style + str(weight), fontfile=str(fontfile))
        return doc, page

    doc, page = page_with_fonts()
    for x, baseline, size, label, color in [
        (36, 750, 22, "Synthetic Name", (0, 0, 0)),
        (36, 708, 13, "Experience", (0, 0, 0)),
        (36, 680, 10, "Fictional Studio", (0, 0, 0)),
        (36, 658, 11, "Platform Engineer", (0, 0, 0)),
        (510, 658, 9, "2021-2024", (0, 0, 0)),
        (36, 630, 10, "Measured red text", (0.8, 0, 0)),
        (36, 610, 10, "Linked label", (0, 0, 0)),
    ]:
        page.insert_text((x, 792-baseline), label, fontname="Fnormal400", fontsize=size, color=color)
    font = fitz.Font(fontfile=str(fonts[("normal", 400)]))
    link_width = font.text_length("Linked label", fontsize=10)
    page.insert_link({"kind": fitz.LINK_URI, "from": fitz.Rect(35, 792-610-11, 36+link_width+1, 792-610+3), "uri": "https://example.test/evidence"})
    page.draw_line((36, 792-599), (575, 792-599), color=(1, 0, 0), width=1)
    page.draw_rect(fitz.Rect(36, 792-575-16, 176, 792-575), color=(0, 0, 0), width=0.9)
    image = fitz.Pixmap(fitz.csRGB, fitz.IRect(0, 0, 1, 1), 0)
    image.set_pixel(0, 0, (255, 0, 0))
    page.insert_image(fitz.Rect(540, 792-730-16, 556, 792-730), pixmap=image)
    doc.subset_fonts()
    doc.save(out / "embedded-review.pdf", garbage=4, deflate=True)
    doc.close()

    doc, page = page_with_fonts()
    x, y = 36, 55
    for key, label in [(("normal", 400), "A "), (("normal", 700), "linked"), (("italic", 400), " word")]:
        style, weight = key
        page.insert_text((x, y), label, fontname="F"+style+str(weight), fontsize=12)
        font = fitz.Font(fontfile=str(fonts[key]))
        width = font.text_length(label, fontsize=12)
        if weight == 700:
            page.insert_link({"kind": fitz.LINK_URI, "from": fitz.Rect(x, y-12, x+width, y+2), "uri": "https://example.test/mixed"})
        x += width
    doc.subset_fonts()
    doc.save(out / "mixed-embedded.pdf", garbage=4, deflate=True)
    doc.close()
    print(f"Fictional embedded review sources: {out}")
