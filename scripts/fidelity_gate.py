"""Fail-closed visual and editable-content comparison primitives for synthetic transfers.

RGB comparison is lossless at the supplied 96 DPI raster: a pixel is changed
when any channel differs (delta > 0). Never resize, crop, align or average pages.
The >16 channel count is diagnostic only; it cannot make a failing page pass.
"""
from collections import Counter
from difflib import SequenceMatcher
import math
from itertools import zip_longest
from pathlib import Path
import re
import unicodedata
from PIL import Image, ImageChops
from fidelity_styles import compare_styles
from fidelity_link_findings import bounded_link_findings
from fidelity_literal_wraps import reconcile_literal_wraps

STRICT_PERCENT = 10
RGB_TOLERANCE = 0
DPI = 96
PAPER_PT_TOLERANCE = 0.1  # existing synthetic PDF/DOM physical tolerance


def compare_raster(expected, actual, diff_path=None):
    if diff_path is not None:
        # A previous run may have written a mask for this page. Never leave
        # stale evidence when the new dimensions/mode cannot be compared.
        Path(diff_path).unlink(missing_ok=True)
    base = {"expected_dimensions": list(expected.size), "actual_dimensions": list(actual.size),
            "color_tolerance_max_channel": RGB_TOLERANCE}
    if expected.size != actual.size or not expected.width or not expected.height:
        return dict(base, passed=False, reason="raster_dimensions_differ",
                    changed_pixels=None, pixels=None, changed_percent=None)
    # Explicitly convert RGB; do not silently accept transparent evidence.
    if expected.mode not in ("RGB", "RGBA") or actual.mode not in ("RGB", "RGBA"):
        return dict(base, passed=False, reason="unsupported_raster_mode",
                    changed_pixels=None, pixels=None, changed_percent=None)
    if any(im.mode == "RGBA" and im.getchannel("A").getextrema() != (255, 255)
           for im in (expected, actual)):
        return dict(base, passed=False, reason="transparent_raster",
                    changed_pixels=None, pixels=None, changed_percent=None)
    channels = ImageChops.difference(expected.convert("RGB"), actual.convert("RGB")).split()
    maximum = ImageChops.lighter(ImageChops.lighter(channels[0], channels[1]), channels[2])
    histogram = maximum.histogram()
    count = expected.width * expected.height
    changed = count - histogram[0]
    # Integer arithmetic: 100/1000 is a failure, 99/1000 is a pass.
    passed = changed * 100 < STRICT_PERCENT * count
    diagnostic = sum(histogram[17:])
    if diff_path is not None:
        mask = maximum.point(lambda value: 255 if value else 0)
        Image.composite(Image.new("RGB", maximum.size, "#d00055"), Image.new("RGB", maximum.size, "white"), mask).save(diff_path)
    return dict(base, passed=passed, reason=None if passed else "changed_pixels_not_below_10_percent",
                changed_pixels=changed, pixels=count,
                changed_percent=changed * 100 / count,
                diagnostic_delta_gt16_percent=diagnostic * 100 / count)


def normalize_text(text):
    # Normalize canonical composition and layout whitespace only. The native
    # PDF list bullet is decorative; DOM readout omits it. Do not drop words,
    # numbers, punctuation or case; do not apply broad OCR normalizations.
    text = unicodedata.normalize("NFC", text)
    text = re.sub(r"(?m)^\s*[•]\s+", "", text)
    return " ".join(text.split())


def page_structure(expected, actual, *, allow_verified_dom_wraps=False):
    """Compare evidence produced from independently rendered page artifacts."""
    failures = []
    expected_text = normalize_text(expected["text"])
    actual_text = normalize_text(actual["text"])
    text_differences = []
    literal_wraps=[]
    if allow_verified_dom_wraps and expected_text!=actual_text:
        actual_text,literal_wraps=reconcile_literal_wraps(expected_text,actual_text,expected.get("literalHyphenWraps"),actual.get("literalHyphenWraps"))
    if expected_text != actual_text:
        failures.append("selectable_text_or_reading_order_differs")
        a,b = expected_text.split(),actual_text.split()
        for change, i,j,k,l in SequenceMatcher(None,a,b,autojunk=False).get_opcodes():
            if change != "equal" and len(text_differences) < 8:
                text_differences.append(dict(change=change, expected_index=i, actual_index=k,
                    expected=a[i:min(j,i+12)], actual=b[k:min(l,k+12)]))
    if not expected_text and not expected.get("images", 0):
        failures.append("unexpected_blank_reference")
    if not actual_text and not actual.get("images", 0):
        failures.append("unexpected_blank_output")
    # The occurrence geometry gate elsewhere additionally checks clickable area.
    geometry=[]
    if "linkRects" in expected or "linkRects" in actual:
        try:
            geometry=bounded_link_findings(expected,actual)
            if geometry:failures.append("hyperlink_geometry_differs")
        except (KeyError,TypeError,ValueError,AttributeError):failures.append("hyperlink_geometry_unavailable")
    elif Counter(expected["links"]) != Counter(actual["links"]):
        failures.append("hyperlink_occurrences_differ")
    if expected.get("images") is None or actual.get("images") is None:
        failures.append("image_evidence_unavailable")
    elif expected["images"] != actual["images"]:
        failures.append("image_occurrences_differ")
    try:
        if len(expected["size"]) != 2 or len(actual["size"]) != 2 or any(
                not math.isfinite(a) or not math.isfinite(b) or a <= 0 or b <= 0 or abs(a-b) >= PAPER_PT_TOLERANCE for a,b in zip(expected["size"], actual["size"])):
            failures.append("physical_page_size_differs")
    except (KeyError, TypeError):
        failures.append("physical_page_size_unavailable")
    return {"passed": not failures, "failures": failures, "text_differences": text_differences,
            "expected_text_length": len(expected_text), "actual_text_length": len(actual_text),
            "verified_literal_hyphen_wraps":literal_wraps,
            "expected_links": len(expected["links"]), "actual_links": len(actual["links"]),
            "link_geometry_findings":geometry,
            "expected_images": expected.get("images"), "actual_images": actual.get("images")}


def compare_documents(expected_pages, actual_pages, diff_dir=None, label="comparison", *, require_styles=False, allow_verified_dom_wraps=False, word_half_point_pages=None):
    """Pages are ordered dictionaries with raster Path, text, links, images, size.
    Missing content or unavailable render artifacts fail rather than disappearing.
    """
    results = []
    if diff_dir is not None:
        diff_dir = Path(diff_dir)
        diff_dir.mkdir(parents=True, exist_ok=True)
    for page, (expected, actual) in enumerate(zip_longest(expected_pages, actual_pages), 1):
        row = {"page": page}
        diff_path = diff_dir / f"{label}-{page}.png" if diff_dir else None
        if diff_path is not None: diff_path.unlink(missing_ok=True)
        if expected is None or actual is None:
            row.update(passed=False, reason="missing_page")
        else:
            try:
                with Image.open(expected["raster"]) as left, Image.open(actual["raster"]) as right:
                    row["raster"] = compare_raster(left, right, diff_path)
                row["structure"] = page_structure(expected, actual,allow_verified_dom_wraps=allow_verified_dom_wraps)
                row["passed"] = row["raster"]["passed"] and row["structure"]["passed"]
                if require_styles or "styleRuns" in expected or "styleRuns" in actual:
                    row["style"]=compare_styles(expected.get("styleRuns"),actual.get("styleRuns"),expected.get("text"),actual.get("text"),word_half_points=word_half_point_pages[page-1] if word_half_point_pages is not None and page<=len(word_half_point_pages) else None)
                    row["passed"]=row["passed"] and row["style"]["passed"]
            except (OSError, KeyError, ValueError, TypeError) as exc:
                row.update(passed=False, reason="unavailable_evidence", detail=str(exc))
        results.append(row)
    return {"passed": bool(results) and len(expected_pages) == len(actual_pages) and all(r["passed"] for r in results),
            "expected_page_count": len(expected_pages), "actual_page_count": len(actual_pages),
            "pages": results}
