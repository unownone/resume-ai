"""Compare clickable occurrences in a measured preview and exported PDF.

One wrapped or styled hyperlink may generate several PDF annotations. The
test below requires every preview fragment to have sufficient overlap with
the union of same-target annotations on its page, not exact annotation count.
"""
from collections import defaultdict
import math


def _rect(value):
    if not isinstance(value, (list, tuple)) or len(value) != 4:
        return None
    x0, y0, x1, y1 = value
    if not all(not isinstance(x,bool) and isinstance(x,(int,float)) and math.isfinite(x) for x in value) or x1 <= x0 or y1 <= y0:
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
                                 if max(0,min(y1 + vertical_pt, d)-max(y0 - vertical_pt, b)) >= minimum_coverage*(d-b)
                                 and min(x1, c) > max(x0, a)]
                    coverage = _union_width(intervals) / (x1-x0)
                    if coverage < minimum_coverage:
                        findings.append(dict(stage="preview_to_export", code="link_occurrence_coverage",
                            severity="error", page=page["page"], block=block.get("id"), target=target,
                            occurrence=occurrence, fragment=number, expected=minimum_coverage,
                            actual=round(coverage, 4), unit="width_fraction", vertical_tolerance_pt=vertical_pt))
    return findings


def bounded_link_findings(expected,actual,pt_tolerance=.1):
    """Exact target inventory and bidirectional bounded clickable fragments.
    Distinct same-URL occurrences cannot disappear; wrapped fragments may differ."""
    def validate(p):
        links=p['links'];rows=p['linkRects'];w,h=p['size']
        if not isinstance(links,list) or not isinstance(rows,list) or not all(isinstance(t,str) and t for t in links):raise ValueError('Invalid link evidence')
        if not all(isinstance(v,(int,float)) and not isinstance(v,bool) and math.isfinite(v) and v>0 for v in (w,h)):raise ValueError('Invalid paper bounds')
        if set(links)!={r['target'] for r in rows}:raise ValueError('Missing or extra clickable targets')
        for r in rows:
            box=_rect(r.get('rect'))
            if not box or box[0] < -pt_tolerance or box[1] < -pt_tolerance or box[2] > w+pt_tolerance or box[3] > h+pt_tolerance:raise ValueError('Invalid or off-page link rectangle')
        return rows
    left,right=validate(expected),validate(actual)
    if set(expected['links'])!=set(actual['links']):return [{'code':'hyperlink_targets_differ'}]
    def one(a,b,direction):
        preview=[dict(page=1,blocks=[dict(id='reference',links=[dict(href=r['target'],fragments=[r['rect']]) for r in a])])]
        return [dict(f,direction=direction) for f in link_findings(preview,[dict(page=1,**r) for r in b])]
    return one(left,right,'reference-to-actual')+one(right,left,'actual-to-reference')
