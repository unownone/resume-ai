"""Compare captured editor pages, authored reference and exported PDF. No real resumes."""
import argparse, json, pathlib, re
import fitz
from PIL import Image, ImageChops, ImageFilter, ImageOps, ImageStat
from fidelity_gate import compare_documents, RGB_TOLERANCE, STRICT_PERCENT

p = argparse.ArgumentParser()
p.add_argument("folder", type=pathlib.Path)
p.add_argument("--assert-parity", action="store_true", help="Gate document geometry, content, page breaks, and tolerant raster ink.")
p.add_argument("--strict-pixels", action="store_true", help="Also require strict per-page <10% exact RGB changes, equal raster dimensions, complete structure and the existing mean RGB gate.")
args = p.parse_args()
if args.strict_pixels and not __debug__:
    raise SystemExit("Strict fidelity requires enabled structural assertions")
root = args.folder
dom = json.loads((root / "preview.json").read_text())
fixture = json.loads((root / "fixture.json").read_text())
assert dom["revision"] == fixture["revision"] and dom["design"] == fixture["design"]
exports = fitz.open(root / "export.pdf")
reference = fitz.open(root / "reference.pdf")
names = ["Alex Fidelity", "Portfolio", "Platform Engineer", "2021–2024", "Backend Engineer", "2018–2021",
         "Experience", "Education", "B.Tech Computer Science, Example College", "including the final phrase."]
annotation = "https://example.com/portfolio"
tolerances = {
    "paper_pt": 0.1, "left_anchor_pt": 1.0, "right_date_pt": 1.5, "top_anchor_pt": 2.5,
    "font_size_pt": 0.15, "raster_max_mean_rgb_0_255": 4.0, "raster_min_ink_recall_at_2px": 0.68,
}

def clean(s):
    return re.sub(r"\s+", " ", s).strip()

def pdf_geometry(pdf):
    found = {}
    pages, annotations, fonts = [], [], set()
    for index, page in enumerate(pdf, 1):
        raw = page.get_text("dict")
        lines = []
        for block in raw["blocks"]:
            for line in block.get("lines", []):
                for span in line["spans"]:
                    s = span["text"]
                    fonts.add(span["font"])
                    if s.strip(): lines.append(s)
                    for name in names:
                        if name in s:
                            boxes = page.search_for(name)
                            rect = next((box for box in boxes if fitz.Rect(span["bbox"]).intersects(box)), fitz.Rect(span["bbox"]))
                            found.setdefault(name, dict(page=index, x0=rect.x0, y0=rect.y0, x1=rect.x1,
                                size=span["size"], font=span["font"], color=f"#{span['color']:06x}", italic=bool(span["flags"] & 2)))
        pages.append(dict(page=index, width=page.rect.width, height=page.rect.height,
                          text=page.get_text(), images=len(page.get_image_info()), first=lines[:3], last=lines[-3:]))
        annotations.extend(dict(page=index, target=url["uri"], rect=list(url["from"]))
                           for url in page.get_links() if "uri" in url)
    return dict(pages=pages, anchors=found, links=annotations, fonts=sorted(fonts))

def rgb_css(color):
    values = re.findall(r"\d+", color)
    return "#" + "".join(f"{int(x):02x}" for x in values[:3]) if len(values) >= 3 else color

def dom_geometry():
    found = {}
    index = {
        "fidelity-name": "Alex Fidelity", "fidelity-contact": "Portfolio",
        "fidelity-role": "Platform Engineer", "fidelity-legacy": "Backend Engineer",
        "fidelity-experience": "Experience", "fidelity-education": "Education", "fidelity-degree": "B.Tech Computer Science, Example College",
    }
    for page in dom["pages"]:
        for block in page["blocks"]:
            pairs = []
            if block["id"] in index:
                pairs.append((index[block["id"]], block["links"][0] if block["id"] == "fidelity-contact" else block))
            if block["dates"]: pairs.append((clean(block["dates"]["text"]), block["dates"]))
            for name, node in pairs:
                x0,y0,x1,_ = node["ink"]
                found[name] = dict(page=page["page"], x0=x0, y0=y0, x1=x1, size=node["size"],
                                   color=rgb_css(node["color"]), italic=node["italic"])
    return found

def raster(page, path):
    pix = page.get_pixmap(matrix=fitz.Matrix(96/72,96/72), alpha=False)
    pix.save(path)
    return Image.open(path).convert("RGB")

def image_comparison(a, b):
    width, height = min(a.width,b.width), min(a.height,b.height)
    a,b = a.crop((0,0,width,height)), b.crop((0,0,width,height))
    diff = ImageChops.difference(a,b)
    masks = [ImageOps.grayscale(im).point(lambda y: 255 if y < 220 else 0) for im in [a,b]]
    matches = [ImageStat.Stat(ImageChops.multiply(masks[i], masks[1-i].filter(ImageFilter.MaxFilter(5)))).sum[0] / max(1,ImageStat.Stat(masks[i]).sum[0]) for i in [0,1]]
    mean=round(sum(ImageStat.Stat(diff).mean)/3,3)
    return dict(mean_rgb=mean, ink_recall_2px=round(min(matches),4),
                strict_rgb_pass=mean < tolerances["raster_max_mean_rgb_0_255"])

ref_data, exp, pre = pdf_geometry(reference), pdf_geometry(exports), dom_geometry()
# Strict evidence compares all pages, never the minimum count or cropped images.
def pdf_stage(doc, measured, prefix):
    pages = []
    for i, page in enumerate(doc, 1):
        path = root / f"{prefix}-{i}.png"
        raster(page, path)
        data = measured["pages"][i - 1]
        pages.append(dict(raster=path, text=data["text"], size=[data["width"], data["height"]],
                          links=[link["target"] for link in measured["links"] if link["page"] == i],
                          images=data["images"]))
    return pages

source_pages = pdf_stage(reference, ref_data, "reference")
export_pages = pdf_stage(exports, exp, "export")
preview_pages = [dict(raster=root / f'preview-{p["page"]}.png',
                 text=p.get("renderedText", "\n".join(b["text"] for b in p["blocks"])), size=p["size"],
                 links=[l["href"] for b in p["blocks"] for l in b["links"] if l["href"]],
                 images=p.get("images")) for p in dom["pages"]]
strict = dict(color_tolerance=RGB_TOLERANCE, threshold_percent_exclusive=STRICT_PERCENT,
              source_to_preview=compare_documents(source_pages, preview_pages, root/"strict-diffs", "source-to-preview"),
              preview_to_export=compare_documents(preview_pages, export_pages, root/"strict-diffs", "preview-to-export"),
              source_to_export=compare_documents(source_pages, export_pages, root/"strict-diffs", "source-to-export"))
strict["passed"] = all(strict[key]["passed"] for key in ("source_to_preview", "preview_to_export", "source_to_export"))
(root / "strict-comparison.json").write_text(json.dumps(strict, indent=2, ensure_ascii=False))
# Preserve prior mean/ink metrics as diagnostics, including their old crop
# behavior. Strict metrics above can never pass a cropped or missing page.
image_pairs = []
for i in range(min(len(dom["pages"]), len(exports), len(reference))):
    source = Image.open(root / f"reference-{i+1}.png").convert("RGB")
    pdf = Image.open(root / f"export-{i+1}.png").convert("RGB")
    preview = Image.open(root / f"preview-{i+1}.png").convert("RGB")
    image_pairs.append(dict(page=i+1, source_to_preview=image_comparison(source,preview),
                            preview_to_export=image_comparison(preview,pdf), source_to_export=image_comparison(source,pdf)))
summary = dict(revision=dom["revision"], design=dom["design"], tolerances=tolerances,
               reference=ref_data, preview=pre, export=exp, raster=image_pairs, strict_gate=strict)
(root / "comparison.json").write_text(json.dumps(summary, indent=2, ensure_ascii=False))
print(json.dumps({ "revision": dom["revision"], "pages": [len(reference), len(dom["pages"]),len(exports)],
    "reference":ref_data["anchors"], "preview":pre, "export":exp["anchors"], "raster":image_pairs}, ensure_ascii=False, indent=2))
if args.assert_parity or args.strict_pixels:
    assert len(exports) == len(dom["pages"]) == len(reference), "Page counts differ"
    for i, page in enumerate(exports):
        pw, ph = dom["pages"][i]["size"]
        assert abs(page.rect.width-pw) < tolerances["paper_pt"] and abs(page.rect.height-ph) < tolerances["paper_pt"]
    ink = exp["anchors"]
    for heading in ["Experience", "Education"]:
        assert ink[heading]["color"] == "#000000" and ink[heading]["page"] == pre[heading]["page"], heading
    assert ink["Education"]["page"] == ink["B.Tech Computer Science, Example College"]["page"] == 2, "Orphan Education heading"
    assert ink["Portfolio"]["color"] == fixture["design"]["color"] and pre["Portfolio"]["color"] == fixture["design"]["color"]
    assert any(item["target"] == annotation and item["page"] == ink["Portfolio"]["page"] for item in exp["links"])
    for date in ["2021–2024","2018–2021"]:
        assert ink[date]["italic"] and "Inter" in ink[date]["font"] and pre[date]["italic"]
        assert abs(ink[date]["x1"] - pre[date]["x1"]) < tolerances["right_date_pt"], date
        assert abs(ink[date]["x1"] - (exports[0].rect.width - 6 * 72 / 25.4)) < tolerances["right_date_pt"], date
    for title in ["Alex Fidelity","Portfolio","Experience","Education","B.Tech Computer Science, Example College"]:
        assert abs(ink[title]["x0"]-pre[title]["x0"]) < tolerances["left_anchor_pt"], title
        assert abs(ink[title]["y0"]-pre[title]["y0"]) < tolerances["top_anchor_pt"], title
        assert abs(ink[title]["size"]-pre[title]["size"]) < tolerances["font_size_pt"], title
    assert "Inter" in ink["Portfolio"]["font"]
    text = clean(" ".join(page["text"] for page in exp["pages"]))
    long = next(node["text"] for node in fixture["children"][-1]["children"] if node["id"] == "fidelity-wrap")
    assert clean(long) in text, "Wrapped text dropped or reordered"
    for note in (node["text"] for node in fixture["children"] if node["id"].startswith("fidelity-note-")):
        assert note in text, note
    for pair in image_pairs:
        result = pair["preview_to_export"]
        if args.strict_pixels:
            assert result["strict_rgb_pass"], pair
        assert result["ink_recall_2px"] >= tolerances["raster_min_ink_recall_at_2px"], pair

    if args.strict_pixels:
        assert strict["passed"], "Strict per-page pixel or structural gate failed; see strict-comparison.json"
