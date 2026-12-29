"""Check previously produced, fictional and provenance-pinned transfer artifacts.

This checker does not execute TeX, open DOCX in a desktop app, or fetch assets.
Trusted fixture runners must create the exact saved preview and native renders.
A missing format, failed renderer, unavailable evidence or absent reference is red.
"""
import argparse
import hashlib
import json
from pathlib import Path
import re
import sys
import zipfile
import fitz

from fidelity_gate import compare_documents, DPI, RGB_TOLERANCE, STRICT_PERCENT
from fidelity_printed_native import compare_printed_native
from fidelity_styles import family as canonical_face
from fidelity_static_fonts import registered as registered_static_face, verified_page_styles
from fidelity_word_sizes import native_word_size_pages
from fidelity_native_reconciliation import reconcile_native_comparisons
from fidelity_word_literal_reconciliation import reconcile_word_comparisons
from consistent_raster import POLICY as VISUAL_POLICY, validate_policy, bind_rasters

INPUTS = {"pdf", "tex", "zip"}
OUTPUTS = {"pdf", "latex-zip", "docx"}
COVERAGE = {"columns", "fonts", "borders", "multipage"}
REJECTIONS = {"missing-required-asset", "hostile-archive"}
RENDERERS = {"pdf": "pdf", "latex-zip": "lualatex", "docx": "libreoffice"}
# No intentional-reflow reference has been approved for this harness yet.
# Future entries must be reviewed as versioned source, not supplied by the run.
APPROVED_REFLOWS = {}


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def resolve_evidence(root, ref):
    if not re.fullmatch(r"[a-f0-9]{64}", ref["sha256"]):
        raise ValueError("Missing or invalid SHA-256")
    p = (root / ref["path"]).resolve()
    if not p.is_relative_to(root) or not p.is_file() or digest(p) != ref["sha256"]:
        raise ValueError(f"Evidence unavailable, outside fixture, or hash mismatch: {ref['path']}")
    return p


def validate_artifact(path, kind):
    # Validate only the minimum container signature and required member
    # inventory; do not extract or execute any native source. This cannot
    # prove that a separate renderer actually used these bytes.
    if kind == "pdf":
        with path.open("rb") as handle:
            if handle.read(5) != b"%PDF-":
                raise ValueError("Artifact is not a downloaded PDF")
    elif kind == "tex":
        if path.suffix.lower() != ".tex" or not path.read_text(encoding="utf-8").strip():
            raise ValueError("Standalone TeX input is absent")
    elif kind in ("zip", "latex-zip", "docx"):
        with zipfile.ZipFile(path) as z:
            names = set(z.namelist())
        if kind == "docx":
            if not {"[Content_Types].xml", "_rels/.rels", "word/document.xml"} <= names:
                raise ValueError("DOCX artifact lacks required OOXML parts")
        elif kind == "latex-zip":
            if "main.tex" not in names:
                raise ValueError("Portable LaTeX artifact does not contain main.tex")
        elif not any(name.lower().endswith(".tex") for name in names):
            raise ValueError("ZIP input does not contain TeX")
    else:
        raise ValueError("Unsupported artifact kind")


def pdf_literal_hyphen_wraps(page):
    # Raw selectable characters, independently observed PDF line boundaries.
    lines = [[dict(c,sourceFont=span["font"],sourceSizePt=span["size"],sourceBold=bool(span["flags"]&16),sourceItalic=bool(span["flags"]&2))
              for span in line["spans"] for c in span["chars"]]
             for block in page.get_text("rawdict")["blocks"] for line in block.get("lines",[])]
    result=[]
    for left,right in zip(lines,lines[1:]):
        left=list(left);right=list(right)
        while left and left[-1]["c"].isspace():left.pop()
        while right and right[0]["c"].isspace():right.pop(0)
        if not left or not right or left[-1]["c"]!="-" or left[-1].get("synthetic") or right[0].get("synthetic") or len(result)>=64:continue
        a="".join(c["c"] for c in left).split();b="".join(c["c"] for c in right).split()
        if not a or not b:continue
        h,r=left[-1],right[0]
        result.append(dict(left=a[-1],right=b[0],realGlyphs=True,hyphenRect=list(h["bbox"]),rightRect=list(r["bbox"]),
            hyphenOrigin=list(h["origin"]),rightOrigin=list(r["origin"]),
            hyphenFont=h["sourceFont"],rightFont=r["sourceFont"],
            hyphenSizePt=h["sourceSizePt"],rightSizePt=r["sourceSizePt"],
            hyphenBold=h["sourceBold"],rightBold=r["sourceBold"],hyphenItalic=h["sourceItalic"],rightItalic=r["sourceItalic"]))
    return result


def pdf_pages(path, dest, label):
    pages = []
    with fitz.open(path) as doc:
        embedded={}
        for i, page in enumerate(doc, 1):
            statuses={}
            for font in page.get_fonts(full=True):
                xref=font[0]
                if xref not in embedded:
                    try:
                        name,ext,_,data=doc.extract_font(xref);embedded[xref]=(name,bool(data) and ext not in ("n/a",""))
                    except (ValueError,RuntimeError,TypeError):embedded[xref]=(None,False)
                name,proved=embedded[xref]
                for label_name in [font[3],name]:
                    try:statuses.setdefault(canonical_face(label_name),set()).add(proved)
                    except ValueError:pass
            def proven_face(name):
                try:return statuses.get(canonical_face(name))=={True}
                except ValueError:return False
            static_styles=verified_page_styles(page,doc)
            def observed_style(s):
                face=s['font'];proved=proven_face(face)
                bold,italic=bool(s['flags']&16),bool(s['flags']&2)
                evidence=None
                if registered_static_face(face):
                    evidence=static_styles.get(canonical_face(face))
                    proved=proved and evidence is not None
                    if evidence is not None:
                        bold,italic=evidence['bold'],evidence['italic']
                # PDF color is already sRGB uint8 in MuPDF's observed span.
                # Its alpha is independent; do not flatten a translucent
                # or unverified span into an apparently opaque color.
                ink=f"#{s['color']:06x}" if s.get('alpha')==255 else None
                return dict(text=s['text'],color=ink,family=face,fontVerified=proved,
                    bold=bold,italic=italic,sizePt=s['size'],rects=[list(s['bbox'])],
                    **({'staticFaceEvidence':evidence} if evidence is not None else {}))
            out = dest / f"{label}-{i}.png"
            page.get_pixmap(matrix=fitz.Matrix(DPI/72,DPI/72), alpha=False).save(out)
            pages.append(dict(raster=out, text=page.get_text(), literalHyphenWraps=pdf_literal_hyphen_wraps(page), size=[page.rect.width,page.rect.height],
                links=[l["uri"] for l in page.get_links() if "uri" in l], images=len(page.get_image_info()),
                linkRects=[dict(target=l["uri"],rect=list(l["from"])) for l in page.get_links() if "uri" in l],
                styleRuns=[observed_style(s) for b in page.get_text("dict")["blocks"] for l in b.get("lines",[]) for s in l["spans"]]))
    return pages


def preview_pages(root, spec, expected_revision):
    evidence = json.loads(resolve_evidence(root, spec["metadata"]).read_text())
    if evidence["revision"] != expected_revision:
        raise ValueError("Preview revision differs from saved fixture")
    pages = evidence["pages"]
    rasters = spec["rasters"]
    if len(pages) != len(rasters) or not pages:
        raise ValueError("Preview rasters missing or unexpected")
    result = []
    for i, page in enumerate(pages, 1):
        if page["page"] != i:
            raise ValueError("Preview pages are not contiguous in reading order")
        result.append(dict(raster=resolve_evidence(root, rasters[i-1]), size=page["size"],
            text=page["renderedText"],literalHyphenWraps=page.get("literalHyphenWraps"),
            links=[l["href"] for b in page["blocks"] for l in b["links"] if l["href"]],
            images=page.get("images"),styleRuns=page.get("styleRuns"),linkRects=[dict(target=l["href"],rect=r) for b in page["blocks"] for l in b["links"] if l["href"] for r in l.get("fragments",[])]))
    return evidence, result


def audit_case(root, case, out):
    if case["source_format"] not in INPUTS:
        raise ValueError("Unknown source format")
    if not all(case.get("provenance", {}).get(key) for key in ("origin", "license", "fixture_version")):
        raise ValueError("Fixture provenance/license/version missing")
    validate_artifact(resolve_evidence(root, case["source_input"]), case["source_format"])
    fixture = json.loads(resolve_evidence(root, case["saved_fixture"]).read_text())
    rev = fixture["revision"]
    if not isinstance(rev, int) or rev < 1:
        raise ValueError("Invalid saved revision")
    preview, saved_pages = preview_pages(root, case["saved_preview"], rev)
    if preview["design"] != fixture["design"]:
        raise ValueError("Saved preview design does not match pinned revision")
    reference = pdf_pages(resolve_evidence(root, case["source_reference_pdf"]), out, "source")
    # User-approved visual policy: the original immutable PDFs are rasterized
    # in the same locked Chromium/PDF.js environment as the saved preview.
    # Independent structural/style extraction and raw threshold are unchanged.
    documents=validate_policy(root,case,resolve_evidence)
    reference_legacy=reference
    reference=bind_rasters(root,documents,"reference",reference_legacy,resolve_evidence)
    source_gate = compare_documents(reference, saved_pages, out / "diffs", "source-to-saved-preview",require_styles=True)
    legacy=dict(source_to_saved_preview=compare_documents(reference_legacy,saved_pages,out/"legacy-diffs","source-to-saved-preview",require_styles=True),selected_preview_to_exports={},source_to_exports={})
    names = set()
    outputs = {}
    source_outputs = {}
    native_literal_candidate = None
    printed_native_evidence = {}
    word_wrap_evidence=[]
    for output in case["outputs"]:
        kind = output["format"]
        if kind not in OUTPUTS or kind in names:
            raise ValueError("Unexpected or duplicated export format")
        names.add(kind)
        if output["revision"] != rev or output.get("renderer") != RENDERERS[kind] or not output.get("renderer_version"):
            raise ValueError("Native renderer/revision evidence missing")
        artifact = resolve_evidence(root, output["artifact"])
        validate_artifact(artifact, kind)
        rendered_path = resolve_evidence(root, output["rendered_pdf"])
        if kind == "pdf" and artifact != rendered_path:
            raise ValueError("PDF render must be the actual downloaded PDF artifact")
        selection = output["selection"]
        if selection["kind"] == "same-as-saved":
            if "approved_reflow" in output:
                raise ValueError("Unexpected alternate baseline for unchanged selection")
            selected_pages = saved_pages
        elif selection["kind"] == "approved-reflow":
            # Approval ties a canonical selection, fixture and exact independent
            # reference hash to a maintained review record, not a runtime flag.
            approval = APPROVED_REFLOWS.get(output["approved_reflow"]["id"])
            canonical_selection = json.dumps(selection, sort_keys=True, separators=(",", ":")).encode()
            approved = dict(case=case["id"], revision=rev, format=kind,
                selection_sha256=hashlib.sha256(canonical_selection).hexdigest(),
                reference_sha256=output["approved_reflow"]["pdf"]["sha256"])
            if not approval or {k: approval.get(k) for k in approved} != approved or not approval.get("review"):
                raise ValueError("Independent reflow baseline not approved")
            raise ValueError("No consistent-renderer approved deliberate reflow proof is supported yet")
        else:
            raise ValueError("No approved comparison reference for selection")
        actual_legacy = pdf_pages(rendered_path, out, kind)
        actual_pages = bind_rasters(root,documents,kind,actual_legacy,resolve_evidence)
        if kind=="latex-zip" and selection["kind"]=="same-as-saved":
            native_literal_candidate=(actual_pages,output)
        word_sizes=native_word_size_pages(artifact,actual_pages) if kind=="docx" and selection["kind"]=="same-as-saved" else None
        printed_native_evidence[kind] = dict(manifest=output, rendered_pdf=rendered_path, pages=actual_pages, word_sizes=word_sizes)
        outputs[kind] = compare_documents(selected_pages, actual_pages, out / "diffs", f"selected-preview-to-{kind}",require_styles=True,allow_verified_dom_wraps=kind=="pdf",word_half_point_pages=word_sizes)
        legacy["selected_preview_to_exports"][kind]=compare_documents(selected_pages,actual_legacy,out/"legacy-diffs",f"selected-preview-to-{kind}",require_styles=True,allow_verified_dom_wraps=kind=="pdf")
        # Report source-to-export separately. For approved deliberate selection/reflow,
        # compare against the explicitly approved reference, not the full source.
        if selection["kind"] == "same-as-saved":
            source_outputs[kind] = compare_documents(reference, actual_pages, out / "diffs", f"source-to-{kind}",require_styles=True,word_half_point_pages=word_sizes)
            legacy["source_to_exports"][kind]=compare_documents(reference_legacy,actual_legacy,out/"legacy-diffs",f"source-to-{kind}",require_styles=True)
            if kind=="docx":
                outputs[kind],word_wrap_evidence=reconcile_word_comparisons(
                    reference,saved_pages,actual_pages,fixture["children"],source_gate,outputs[kind],source_outputs[kind],artifact,
                    source_format=case["source_format"],renderer=output["renderer"],source_revision=rev,
                    preview_revision=preview["revision"],native_revision=output["revision"],selection=selection["kind"])
    native_wrap_evidence=[]
    if native_literal_candidate is not None:
        native_pages,native_output=native_literal_candidate
        source_gate,outputs["latex-zip"],native_wrap_evidence=reconcile_native_comparisons(
            reference,saved_pages,native_pages,fixture["children"],source_gate,outputs["latex-zip"],source_outputs["latex-zip"],
            source_format=case["source_format"],renderer=native_output["renderer"],source_revision=rev,
            preview_revision=preview["revision"],native_revision=native_output["revision"],selection=native_output["selection"]["kind"])
    # Keep the legacy cross-engine report entirely raw. The only corrected
    # comparisons require immutable same-revision source/DOM/native proof.
    missing = sorted(OUTPUTS - names)
    # The previous HTML/editor gate remains exactly as before. The printed
    # document is now an additional independent native comparison, never a
    # replacement reference for the editor or source comparisons above.
    editor_gate_passed=source_gate["passed"] and not missing and all(v["passed"] for v in outputs.values()) and all(v["passed"] for v in source_outputs.values())
    printed_native_gate=compare_printed_native(printed_native_evidence,rev,out/"print-diffs")
    return dict(passed=editor_gate_passed and printed_native_gate["passed"],
                editor_gate_passed=editor_gate_passed, printed_pdf_native_gate=printed_native_gate,
                source_to_saved_preview=source_gate, selected_preview_to_exports=outputs,
                source_to_exports=source_outputs, missing_outputs=missing, visual_policy=VISUAL_POLICY, legacy_cross_engine=legacy,
                native_literal_separator_evidence=native_wrap_evidence,word_literal_separator_evidence=word_wrap_evidence)


def validate_pinned_cases(spec, pins):
    def case_keys(rows):
        pairs={c["id"]:(c["source_format"],c["source_input"]["sha256"],c["source_reference_pdf"]["sha256"]) for c in rows}
        if len(pairs)!=len(rows):raise ValueError("Duplicate corpus case IDs")
        return pairs
    if case_keys(pins["cases"])!=case_keys(spec["cases"]+spec.get("blocked_cases",[])):
        raise ValueError("Pinned corpus cases missing, extra or changed")
    def rejection_keys(rows):
        pairs={c["kind"]:c["source_input"]["sha256"] for c in rows}
        if len(pairs)!=len(rows):raise ValueError("Duplicate rejection controls")
        return pairs
    if rejection_keys(pins["rejection_inputs"])!=rejection_keys(spec.get("rejections",[])):
        raise ValueError("Pinned rejection controls missing, extra or changed")


def audit(manifest_path, output_dir, pins=None):
    spec = json.loads(manifest_path.read_text())
    if spec.get("schemaVersion") != 1 or spec.get("dpi") != DPI or spec.get("rgb_tolerance") != RGB_TOLERANCE:
        raise ValueError("Unrecognized/potentially relaxed gate configuration")
    root = manifest_path.parent.resolve()
    results = {}
    formats, coverage = set(), set()
    failures = []
    if pins is not None:
        try:validate_pinned_cases(spec,pins)
        except (KeyError,ValueError,TypeError) as exc:failures.append(str(exc))
    for case in spec["cases"]:
        cid = case.get("id", "")
        if not re.fullmatch(r"[a-z0-9][a-z0-9-]{0,79}", cid) or cid in results:
            raise ValueError("Invalid or duplicate case ID")
        try:
            dest = output_dir / cid
            dest.mkdir(parents=True, exist_ok=True)
            results[cid] = audit_case(root, case, dest)
            formats.add(case["source_format"])
            coverage.update(case.get("coverage", []))
        except (KeyError, RuntimeError, OSError, ValueError, TypeError, zipfile.BadZipFile) as exc:
            results[cid] = {"passed": False, "error": str(exc)}
    # A deliberately selected corpus input that cannot be imported is red,
    # even when another case covers the same format and layout.
    for blocked in spec.get("blocked_cases", []):
        cid=blocked["id"]
        if not re.fullmatch(r"[a-z0-9][a-z0-9-]{0,79}",cid) or cid in results:
            raise ValueError("Invalid or duplicate blocked case ID")
        try:
            resolve_evidence(root, blocked["source_input"])
            resolve_evidence(root, blocked["source_reference_pdf"])
            report=json.loads(resolve_evidence(root, blocked["report"]).read_text())
            results[cid]={"passed":False,"blocked":True,"reason":report["reason"]}
        except (KeyError, OSError, ValueError, TypeError) as exc:
            results[cid]={"passed":False,"error":str(exc)}
    if INPUTS - formats:
        failures.append("Missing successful-to-audit import format evidence: " + ", ".join(sorted(INPUTS-formats)))
    if COVERAGE - coverage:
        failures.append("Missing declared layout coverage: " + ", ".join(sorted(COVERAGE-coverage)))
    # Expected-rejection evidence is separate from render parity. It cannot
    # count as a successful import or compensate for a missing output.
    rejection_results = {}
    for rejection in spec.get("rejections", []):
        key = rejection.get("kind")
        if not isinstance(key, str) or key not in REJECTIONS or key in rejection_results:
            raise ValueError("Unexpected or duplicate rejection control")
        try:
            resolve_evidence(root, rejection["source_input"])
            report = json.loads(resolve_evidence(root, rejection["report"]).read_text())
            passed = (report.get("kind") == key and report.get("blocked") is True
                      and report.get("saved_revision", -1) is None
                      and report.get("native_execution_count") == 0
                      and bool(report.get("reason")))
            rejection_results[key] = {"passed": passed}
        except (KeyError, OSError, ValueError, TypeError) as exc:
            rejection_results[key] = {"passed": False, "error": str(exc)}
    if REJECTIONS - rejection_results.keys():
        failures.append("Missing expected-rejection evidence: " + ", ".join(sorted(REJECTIONS-rejection_results.keys())))
    return {"passed": bool(results) and not failures and all(r["passed"] for r in results.values())
                    and all(r["passed"] for r in rejection_results.values()),
            "schemaVersion": 1, "dpi": DPI, "rgb_tolerance": RGB_TOLERANCE,
            "strict_percent_exclusive": STRICT_PERCENT, "visual_policy":VISUAL_POLICY, "failures": failures, "cases": results,
            "printed_pdf_native_gate": {"passed":bool(results) and not failures and all(r.get("printed_pdf_native_gate",{}).get("passed") is True for r in results.values()),
                "passed_cases":sum(r.get("printed_pdf_native_gate",{}).get("passed") is True for r in results.values()),
                "total_cases":len(results),"policy":"independent-actual-printed-pdf-to-native"},
            "rejections": rejection_results}


def main():
    p = argparse.ArgumentParser()
    p.add_argument("manifest", type=Path)
    p.add_argument("output", type=Path)
    a = p.parse_args()
    a.output.mkdir(parents=True, exist_ok=True)
    try:
        pins=json.loads((Path(__file__).resolve().parent.parent/"test/fixtures/fictional-resume-input-manifest.json").read_text())
        result = audit(a.manifest.resolve(), a.output.resolve(),pins)
    except Exception as exc:
        result = {"passed": False, "error": str(exc)}
    (a.output/"matrix-results.json").write_text(json.dumps(result, indent=2, ensure_ascii=False))
    print(json.dumps(result, indent=2, ensure_ascii=False))
    return 0 if result["passed"] else 1

if __name__ == "__main__":
    sys.exit(main())
