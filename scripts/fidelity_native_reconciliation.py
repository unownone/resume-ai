"""Narrow three-renderer extraction-separator proof.

Only the matrix's immutable same-revision TeX/ZIP native LuaLaTeX output may
corroborate this proof. This never changes pixels, geometry, link/image/size
checks, original raw text or style evidence, or any PDF/Word output report.
"""
from copy import deepcopy
from fidelity_gate import normalize_text, page_structure
from fidelity_styles import compare_styles
from fidelity_native_literal_wraps import reconcile_native_literal_wraps

TEXT_FAILURE="selectable_text_or_reading_order_differs"


def reconcile_native_comparisons(source_pages,preview_pages,native_pages,saved_children,
                                 source_preview,preview_native,source_native,*,
                                 source_format,renderer,source_revision,preview_revision,native_revision,selection):
    """Return two corrected comparison copies and explicit evidence records.

    All source/native comparison results stay raw. The caller must already
    have bound the documents to the independent fixture, exact saved preview,
    actual downloaded artifact, renderer and actual output PDF. No runtime
    manifest flag or supplied proof can declare an exception.
    """
    if source_format not in ("tex","zip") or renderer!="lualatex" or selection!="same-as-saved" or (
        not isinstance(source_revision,int) or isinstance(source_revision,bool) or source_revision<1
        or source_revision!=preview_revision or source_revision!=native_revision):
        return source_preview,preview_native,[]
    reports=(source_preview,preview_native,source_native)
    count=len(source_pages)
    if not count or len(preview_pages)!=count or len(native_pages)!=count or any(
        len(report.get("pages",[]))!=count or report.get("expected_page_count")!=count or
        report.get("actual_page_count")!=count for report in reports):
        return source_preview,preview_native,[]
    candidates=[]
    for idx,(source,dom,native) in enumerate(zip(source_pages,preview_pages,native_pages)):
        sp,pn,sn=(report["pages"][idx] for report in reports)
        if any(row.get("page")!=idx+1 for row in (sp,pn,sn)):continue
        # Verify exactly one structural class is in dispute on both target
        # comparisons. All other structure and independent style checks must
        # already pass. No missing geometry or link/image evidence is cured.
        raw_sp=page_structure(source,dom);raw_pn=page_structure(dom,native);raw_sn=page_structure(source,native)
        if raw_sp["failures"]!=[TEXT_FAILURE] or raw_pn["failures"]!=[TEXT_FAILURE] or not raw_sn["passed"]:
            continue
        if any(row.get("structure")!=raw for row,raw in ((sp,raw_sp),(pn,raw_pn),(sn,raw_sn))):
            continue
        independent_sp=compare_styles(source.get("styleRuns"),dom.get("styleRuns"),source["text"],dom["text"])
        independent_pn=compare_styles(dom.get("styleRuns"),native.get("styleRuns"),dom["text"],native["text"])
        independent_sn=compare_styles(source.get("styleRuns"),native.get("styleRuns"),source["text"],native["text"])
        if any(not style["passed"] or row.get("style")!=style for row,style in (
            (sp,independent_sp),(pn,independent_pn),(sn,independent_sn))):
            continue
        if any(not isinstance(row.get("raster",{}).get("passed"),bool) for row in (sp,pn,sn)):continue
        corrected,proof=reconcile_native_literal_wraps(
            normalize_text(dom["text"]),normalize_text(native["text"]),normalize_text(source["text"]),
            dom.get("literalHyphenWraps"),source.get("literalHyphenWraps"),native.get("literalHyphenWraps"),saved_children,
            source_style_verified=independent_sn["passed"],preview_style_verified=independent_pn["passed"])
        if not proof or corrected!=normalize_text(dom["text"]):continue
        candidates.append((idx,proof))
    if not candidates:return source_preview,preview_native,[]
    source_result,native_result=deepcopy(source_preview),deepcopy(preview_native)
    evidence=[]
    for idx,proof in candidates:
        evidence.append(dict(page=idx+1,policy="triple-literal-hyphen-separator-v1",source_revision=source_revision,
            source_format=source_format,renderer=renderer,verified_literal_hyphen_wraps=deepcopy(proof)))
        for report in (source_result,native_result):
            row=report["pages"][idx];structure=row["structure"]
            # Leave original text lengths and difference list untouched and
            # retain explicit original failure state for auditability.
            structure["raw_text_differences"]=deepcopy(structure["text_differences"])
            structure["raw_failures"]=list(structure["failures"])
            structure["raw_passed"]=structure["passed"]
            structure["verified_native_literal_hyphen_wraps"]=deepcopy(proof)
            structure["failures"]=[];structure["passed"]=True
            row["passed"]=row["raster"]["passed"] and row["style"]["passed"]
    for report in (source_result,native_result):
        report["passed"]=all(row["passed"] for row in report["pages"])
    return source_result,native_result,evidence
