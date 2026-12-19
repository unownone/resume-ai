"""Compare clickable occurrences in a measured preview and exported PDF.

One wrapped or styled hyperlink may generate several PDF annotations. The
test below requires every preview fragment to have sufficient overlap with
the union of same-target annotations on its page, not exact annotation count.
"""
from collections import defaultdict


def _rect(value):
    if not isinstance(value, (list, tuple)) or len(value) != 4:
        return None
    x0, y0, x1, y1 = value
    if not all(isinstance(x, (int, float)) for x in value) or x1 <= x0 or y1 <= y0:
        return None
    return x0, y0, x1, y1


def _union_width(intervals):
    width = 0
    end = None
    for left, right in sorted(intervals):
        if end is None or left >= end:
            width += right - left
            end = right
        elif right > end:
            width += right - end
            end = right
    return width


def link_findings(preview_pages, pdf_links, *, minimum_coverage=.65, vertical_pt=3):
    by_target_page = defaultdict(list)
    for link in pdf_links:
        rect = _rect(link.get("rect"))
        if rect:
            by_target_page[link["target"], link["page"]].append(rect)
    findings = []
    for page in preview_pages:
        for block in page.get("blocks", []):
            for occurrence, anchor in enumerate(block.get("links", []), 1):
                target = anchor.get("href")
                if not target:
                    continue
                if "fragments" not in anchor:
                    findings.append(dict(stage="preview_to_export", code="link_occurrence_unverified",
                        severity="info", page=page["page"], block=block.get("id"), target=target,
                        occurrence=occurrence, reason="Preview capture lacks per-line link geometry."))
                    continue
                fragments = [box for raw in anchor["fragments"] if (box := _rect(raw))]
                if not fragments:
                    findings.append(dict(stage="preview_to_export", code="link_occurrence_unverified",
                        severity="info", page=page["page"], block=block.get("id"), target=target,
                        occurrence=occurrence, reason="No measurable link fragments."))
                    continue
                candidates = by_target_page[target, page["page"]]
                for number, (x0, y0, x1, y1) in enumerate(fragments, 1):
                    # Overlap on the same baseline, allowing the browser and PDF
                    # to disagree slightly about text box vertical metrics.
                    intervals = [(max(x0, a), min(x1, c)) for a, b, c, d in candidates
                                 if min(y1 + vertical_pt, d) > max(y0 - vertical_pt, b)
                                 and min(x1, c) > max(x0, a)]
                    coverage = _union_width(intervals) / (x1-x0)
                    if coverage < minimum_coverage:
                        findings.append(dict(stage="preview_to_export", code="link_occurrence_coverage",
                            severity="error", page=page["page"], block=block.get("id"), target=target,
                            occurrence=occurrence, fragment=number, expected=minimum_coverage,
                            actual=round(coverage, 4), unit="width_fraction", vertical_tolerance_pt=vertical_pt))
    return findings
