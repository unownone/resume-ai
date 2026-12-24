"""Exact logical Word separator proof, with the same measured wrap constraints.

Only same-revision source TeX/ZIP and actual downloaded editable DOCX, under
independent native rendering/style evidence. Never alter visual/geometry
checks, source/native reports, original raw text, or LuaLaTeX evidence.
"""
from copy import deepcopy
import hashlib
import math
import re
import zipfile
import xml.etree.ElementTree as ET

from fidelity_gate import normalize_text, page_structure
from fidelity_styles import compare_styles
from fidelity_native_literal_wraps import reconcile_native_literal_wraps
from fidelity_native_reconciliation import TEXT_FAILURE
from fidelity_word_sizes import W, native_word_size_pages


def word_literal(docx, saved_children, block_id, token):
    # Only a single explicit text run in an unambiguous ordinary paragraph
    # matching the exact saved visible block qualifies. Neither split runs,
    # generated fields nor tracked/hidden text are evidence for this policy.
    with zipfile.ZipFile(docx) as z:
        members = [i for i in z.infolist() if i.filename == "word/document.xml"]
        if len(members) != 1 or members[0].file_size > 2_000_000:return
        raw=z.read(members[0])
    if b"<!DOCTYPE" in raw.upper() or b"<!ENTITY" in raw.upper():return
    root=ET.fromstring(raw)
    if root.tag!=W+"document":return
    stack=list(saved_children);saved_text=None
    while stack:
        n=stack.pop()
        if n.get("hidden"):continue
        if n["id"]==block_id:
            if saved_text is not None:return
            saved_text=n["text"]
        stack.extend(n.get("children",[]))
    if not isinstance(saved_text,str):return
    parents={child:parent for parent in root.iter() for child in parent}
    all_paragraphs=list(root.iter(W+"p"))
    if len(all_paragraphs)>10000:return
    # Count all logical paragraphs, including unsupported ones, to reject
    # ambiguous duplicate words. A match must be one ordinary text paragraph.
    matches=[]
    for i,p in enumerate(all_paragraphs):
        value="".join(t.text or "" for t in p.iter(W+"t"))
        occurrences=value.split().count(token)
        if occurrences:matches.extend([(i,p,value)]*occurrences)
    if len(matches)!=1:return
    i,p,value=matches[0]
    if value!=saved_text:return
    ancestor=parents.get(p)
    while ancestor is not None:
        if ancestor.tag not in {W+x for x in ("document","body","tbl","tr","tc")}:return
        ancestor=parents.get(ancestor)
    if any(c.tag not in {W+"pPr",W+"r"} for c in p):return
    runs=p.findall(W+"r")
    if any(any(c.tag not in {W+"rPr",W+"t"} for c in r) for r in runs):return
    if any(r.find(W+"rPr/"+W+"vanish") is not None or r.find(W+"rPr/"+W+"webHidden") is not None for r in runs):return
    texts=[t for r in runs for t in r.findall(W+"t") if (t.text or "").split().count(token)]
    if len(texts)!=1 or (texts[0].text or "").split().count(token)!=1:return
    size=parents[texts[0]].findall(W+"rPr/"+W+"sz")
    if len(size)!=1:return
    raw_size=size[0].get(W+"val","")
    if not re.fullmatch(r"[1-9][0-9]{0,2}",raw_size):return
    return dict(paragraph_index=i,paragraph_sha256=hashlib.sha256(value.encode()).hexdigest(),
                xml_sha256=hashlib.sha256(raw).hexdigest(),literal_in_single_word_text=True,half_point_size=int(raw_size))


def reconcile_word_comparisons(source_pages,preview_pages,native_pages,saved_children,
                               source_preview,preview_native,source_native,docx,*,
                               source_format,renderer,source_revision,preview_revision,native_revision,selection):
    if source_format not in ("tex","zip") or renderer!="libreoffice" or selection!="same-as-saved" or (
        not isinstance(source_revision,int) or isinstance(source_revision,bool) or source_revision<1
        or source_revision!=preview_revision or source_revision!=native_revision):
        return preview_native,[]
    count=len(source_pages);reports=(source_preview,preview_native,source_native)
    if not count or len(preview_pages)!=count or len(native_pages)!=count or any(
        len(report.get("pages",[]))!=count or report.get("expected_page_count")!=count or
        report.get("actual_page_count")!=count for report in reports):
        return preview_native,[]
    try:
        # Full exact native PDF character order and actual DOCX legal size
        # evidence. This is the unchanged owner-approved half-point policy.
        sizes=native_word_size_pages(docx,native_pages)
    except (ValueError,KeyError,TypeError,OSError,zipfile.BadZipFile,ET.ParseError):
        return preview_native,[]
    result=deepcopy(preview_native);evidence=[]
    for idx,(source,dom,native) in enumerate(zip(source_pages,preview_pages,native_pages)):
        sp,pn,sn=(report["pages"][idx] for report in reports)
        if any(row.get("page")!=idx+1 for row in (sp,pn,sn)):continue
        raw_sp=page_structure(source,dom);raw_pn=page_structure(dom,native);raw_sn=page_structure(source,native)
        if raw_sp["failures"]!=[TEXT_FAILURE] or raw_pn["failures"]!=[TEXT_FAILURE] or not raw_sn["passed"]:continue
        if any(row.get("structure")!=raw for row,raw in ((sp,raw_sp),(pn,raw_pn),(sn,raw_sn))):continue
        style_sp=compare_styles(source.get("styleRuns"),dom.get("styleRuns"),source["text"],dom["text"])
        style_pn=compare_styles(dom.get("styleRuns"),native.get("styleRuns"),dom["text"],native["text"],word_half_points=sizes[idx])
        style_sn=compare_styles(source.get("styleRuns"),native.get("styleRuns"),source["text"],native["text"],word_half_points=sizes[idx])
        if any(not s["passed"] or row.get("style")!=s for row,s in ((sp,style_sp),(pn,style_pn),(sn,style_sn))):continue
        if any(not isinstance(row.get("raster",{}).get("passed"),bool) for row in (sp,pn,sn)):continue
        corrected,proof=reconcile_native_literal_wraps(normalize_text(dom["text"]),normalize_text(native["text"]),normalize_text(source["text"]),
            dom.get("literalHyphenWraps"),source.get("literalHyphenWraps"),native.get("literalHyphenWraps"),saved_children,
            source_style_verified=True,preview_style_verified=True)
        # Require a single exact literal discrepancy and independently
        # matching editable XML. The previous glyph/baseline geometry guard
        # remains unchanged and all other text must already match.
        if len(proof)!=1 or corrected!=normalize_text(dom["text"]):continue
        try:logical=word_literal(docx,saved_children,proof[0]["blockId"],proof[0]["token"])
        except (ValueError,KeyError,TypeError,OSError,zipfile.BadZipFile,ET.ParseError):continue
        if not logical:continue
        # A literal token size must agree with exact Word legal size, both
        # native rendered glyphs and nearest source/DOM size. The normal
        # strict style checker never needs its rounding exception if reported
        # sizes coincide, so independently bind this token's explicit w:sz.
        half=logical["half_point_size"]
        token=proof[0]["token"];left=proof[0]["left"];right=proof[0]["right"]
        d=next(w for w in dom["literalHyphenWraps"] if w.get("token")==token)
        s=next(w for w in source["literalHyphenWraps"] if w.get("left")==left and w.get("right")==right)
        n=next(w for w in native["literalHyphenWraps"] if w.get("left")==left and w.get("right")==right)
        if any(math.floor(float(v)*2+.5)!=half for v in (d["sizePt"],s["hyphenSizePt"],s["rightSizePt"])) or any(
            abs(float(v)-half/2)>.0001 for v in (n["hyphenSizePt"],n["rightSizePt"])):continue
        evidence.append(dict(page=idx+1,policy="editable-word-literal-hyphen-separator-v1",source_revision=source_revision,
            source_format=source_format,renderer=renderer,verified_literal_hyphen_wraps=deepcopy(proof),editable_word=logical))
        row=result["pages"][idx];structure=row["structure"]
        structure["raw_text_differences"]=deepcopy(structure["text_differences"])
        structure["raw_failures"]=list(structure["failures"])
        structure["raw_passed"]=structure["passed"]
        structure["verified_native_literal_hyphen_wraps"]=deepcopy(proof)
        structure["verified_editable_word_literal"]=logical
        structure["failures"]=[];structure["passed"]=True
        row["passed"]=row["raster"]["passed"] and row["style"]["passed"]
    if not evidence:return preview_native,[]
    result["passed"]=all(row["passed"] for row in result["pages"])
    return result,evidence
