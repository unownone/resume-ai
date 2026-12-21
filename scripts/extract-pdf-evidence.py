"""Local PDF evidence adapter; source PDF is not uploaded or executed."""
import argparse
import json
from pathlib import Path
import re
import subprocess
import sys
from urllib.parse import urlsplit

MAX_BYTES = 12 * 1024 * 1024
MAX_PAGES = 12
MAX_ROWS = 60
MAX_RUNTIME_SECONDS = 20
FONT_PREFIX = re.compile(r"^[A-Z]{6}\+")
BULLET = re.compile(r"^\s*[•‣▪◦]\s*")

def bounds(rect):
    return [round(float(v), 3) for v in rect]

def safe_url(value):
    try:
        uri = urlsplit(value)
        return (len(value) <= 2048 and not any(c.isspace() or ord(c) < 32 for c in value)
                and (uri.scheme in ("http", "https") and bool(uri.hostname)
                     and not uri.username and not uri.password
                     or uri.scheme in ("mailto", "tel") and bool(uri.path)))
    except ValueError:
        return False

def coalesce(runs, run):
    if runs and {k: v for k, v in runs[-1].items() if k != "text"} == {k: v for k, v in run.items() if k != "text"} and len(runs[-1]["text"] + run["text"]) <= 2000:
        runs[-1]["text"] += run["text"]
    else:
        runs.append(run)

def extract(path):
    import pymupdf as pdf
    with Path(path).open("rb") as file:
        data = file.read(MAX_BYTES + 1)
    if len(data) > MAX_BYTES:
        raise ValueError("PDF exceeds the 12 MiB local import limit.")
    if not data.startswith(b"%PDF-"):
        raise ValueError("Invalid PDF header.")
    pages, warnings, rows = [], [], []
    with pdf.open(stream=data, filetype="pdf") as document:
        if document.needs_pass or document.is_encrypted:
            raise ValueError("PDF is encrypted. Open or decrypt an authorized copy locally first.")
        if document.is_repaired or not 1 <= document.page_count <= MAX_PAGES:
            raise ValueError("Malformed or repaired PDF, or document exceeds the 12-page limit.")
        for number, page in enumerate(document, 1):
            warn = lambda code: warnings.append({"page": number, "code": code})
            links = []
            for annotation in page.get_links():
                uri = annotation.get("uri")
                if isinstance(uri, str) and safe_url(uri):
                    links.append((pdf.Rect(annotation["from"]) * page.derotation_matrix, uri))
                else:
                    warn("unsupported_link_annotation")
            raw = page.get_text("rawdict", flags=pdf.TEXTFLAGS_RAWDICT & ~pdf.TEXT_PRESERVE_IMAGES)
            lines, spans = [], []

            for block in raw["blocks"]:
                for line in block.get("lines", []):
                    runs, observed = [], None
                    for span in line["spans"]:
                        if span.get("alpha", 255) == 0:
                            continue
                        font = FONT_PREFIX.sub("", span["font"])
                        if observed is None:
                            observed = font
                        if len(spans) >= 2400:
                            raise ValueError("PDF page exceeds the typography evidence budget.")
                        spans.append({"bbox": bounds(span["bbox"]), "family": font,
                                      "sizePt": span["size"], "color": "#%06x" % span["color"],
                                      "flags": span["flags"]})
                        for char in span["chars"]:
                            character = char["c"]
                            if not character:
                                continue
                            box = pdf.Rect(char["bbox"])
                            midpoint = pdf.Point((box.x0 + box.x1) / 2, char["origin"][1])
                            candidates = {uri for rect, uri in links if midpoint in rect and box.x0 >= rect.x0 - 0.25 and box.x1 <= rect.x1 + 0.25}
                            run = {"text": character}
                            if span["flags"] & pdf.TEXT_FONT_BOLD:
                                run["bold"] = True
                            if span["flags"] & pdf.TEXT_FONT_ITALIC:
                                run["italic"] = True
                            if span.get("char_flags", 0) & 2:
                                run["underline"] = True
                            if len(candidates) == 1:
                                run["link"] = {"href": next(iter(candidates)), "evidence": "exact-annotation-span"}
                            elif len(candidates) > 1:
                                warn("ambiguous_link_annotation")
                            coalesce(runs, run)
                    content = "".join(run["text"] for run in runs)
                    if not content.strip():
                        continue
                    if len(runs) > 40 or sum(len(run["text"]) + len(run.get("link", {}).get("href", "")) for run in runs) > 10000:
                        raise ValueError("A PDF line exceeds the import evidence budget; split the source before importing.")
                    if tuple(line["dir"]) != (1.0, 0.0):
                        warn("rotated_text_order_unverified")
                    lines.append((bounds(line["bbox"]), runs, observed))
            xmid = raw["width"] / 2
            side_lines = [line for line in lines if line[0][2] < xmid or line[0][0] > xmid]
            if (any(box[2] < xmid for box, *_ in side_lines) and any(box[0] > xmid for box, *_ in side_lines)) or page.rotation:
                warn("multi_column_reading_order_requires_review")
            geometries = []
            for box, runs, font in lines:
                content = "".join(run["text"] for run in runs)
                kind = "bullet" if BULLET.match(content) else "paragraph"
                if kind == "paragraph" and re.fullmatch(r"WORK EXPERIENCE|PROFESSIONAL EXPERIENCE|EXPERIENCE", content.strip(), re.I) and all(run.get("bold") for run in runs):
                    kind = "experience-heading"
                elif kind == "paragraph" and re.fullmatch(r"EDUCATION|SKILLS|PROJECTS|CERTIFICATIONS", content.strip(), re.I) and all(run.get("bold") for run in runs):
                    kind = "heading"
                # Keep the bullet marker as source text in the evidence, for review.
                item = {"sourceId": f"pdf-row-{len(rows) + 1}", "page": number, "kind": kind, "runs": runs}
                if font and len(font) <= 150:
                    item["observedFont"] = font
                rows.append(item)
                geometries.append({"sourceId": item["sourceId"], "bbox": box})
                if len(rows) > MAX_ROWS:
                    raise ValueError("PDF exceeds the 60-row staging limit; split the source before importing.")
            images = [{"bbox": bounds(i["bbox"]), "width": i["width"], "height": i["height"]} for i in page.get_image_info()]
            if images:
                warn("images_geometry_only")
            shapes = []
            for path in page.get_drawings():
                for segment in path["items"]:
                    if len(shapes) >= 2000:
                        raise ValueError("PDF page exceeds the vector evidence budget.")
                    if segment[0] == "l" and path.get("color"):
                        shapes.append({"kind": "line", "from": bounds(segment[1]), "to": bounds(segment[2]),
                                       "stroke": list(path["color"]), "widthPt": path.get("width")})
                    elif segment[0] == "re":
                        shapes.append({"kind": "rectangle", "bbox": bounds(segment[1]), "stroke": path.get("color"),
                                       "fill": path.get("fill"), "widthPt": path.get("width")})
                    else:
                        warn("unsupported_vector_decoration")
            if shapes:
                warn("vector_geometry_only")
            if not lines:
                warn("page_needs_ocr" if images else "page_has_no_extractable_text")
            pages.append({"page": number, "widthPt": raw["width"], "heightPt": raw["height"], "rotation": page.rotation,
                          "rows": geometries, "spans": spans, "images": images, "shapes": shapes})
    if not rows:
        raise ValueError("No extractable text. An image-only PDF needs OCR before import.")
    if sum(len(run["text"]) + len(run.get("link", {}).get("href", "")) for row in rows for run in row["runs"]) > 100000:
        raise ValueError("PDF exceeds the total staging text budget.")
    unique_warnings = list({(w["page"], w["code"]): w for w in warnings}.values())
    return {"evidence": {"format": "pdf", "rows": rows}, "pages": pages, "warnings": unique_warnings}

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pdf")
    parser.add_argument("--extract-worker", action="store_true", help=argparse.SUPPRESS)
    args = parser.parse_args()
    if args.extract_worker:
        try:
            print(json.dumps(extract(args.pdf), allow_nan=False))
        except Exception as error:
            print(str(error) if isinstance(error, ValueError) else
                  "PDF extraction failed. Check the file and install the local fidelity requirements.",
                  file=sys.stderr)
            return 1
        return 0
    try:
        return subprocess.run([sys.executable, __file__, "--extract-worker", "--", args.pdf],
                              timeout=MAX_RUNTIME_SECONDS, check=False).returncode
    except subprocess.TimeoutExpired:
        print("PDF exceeded the 20-second local extraction limit.", file=sys.stderr)
        return 1

if __name__ == "__main__":
    raise SystemExit(main())
