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


def pdf_pages(path, dest, label):
    pages = []
    with fitz.open(path) as doc:
        for i, page in enumerate(doc, 1):
            out = dest / f"{label}-{i}.png"
            page.get_pixmap(matrix=fitz.Matrix(DPI/72,DPI/72), alpha=False).save(out)
            pages.append(dict(raster=out, text=page.get_text(), size=[page.rect.width,page.rect.height],
                links=[l["uri"] for l in page.get_links() if "uri" in l], images=len(page.get_image_info())))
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
            text=page["renderedText"],
            links=[l["href"] for b in page["blocks"] for l in b["links"] if l["href"]],
            images=page.get("images")))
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
    source_gate = compare_documents(reference, saved_pages, out / "diffs", "source-to-saved-preview")
    names = set()
    outputs = {}
    source_outputs = {}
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
            selected_pages = pdf_pages(resolve_evidence(root, output["approved_reflow"]["pdf"]), out, f"{kind}-approved")
        else:
            raise ValueError("No approved comparison reference for selection")
        actual_pages = pdf_pages(rendered_path, out, kind)
        outputs[kind] = compare_documents(selected_pages, actual_pages, out / "diffs", f"selected-preview-to-{kind}")
        # Report source-to-export separately. For approved deliberate selection/reflow,
        # compare against the explicitly approved reference, not the full source.
        if selection["kind"] == "same-as-saved":
            source_outputs[kind] = compare_documents(reference, actual_pages, out / "diffs", f"source-to-{kind}")
    missing = sorted(OUTPUTS - names)
    return dict(passed=source_gate["passed"] and not missing and all(v["passed"] for v in outputs.values()) and all(v["passed"] for v in source_outputs.values()),
                source_to_saved_preview=source_gate, selected_preview_to_exports=outputs,
                source_to_exports=source_outputs, missing_outputs=missing)


def audit(manifest_path, output_dir):
    spec = json.loads(manifest_path.read_text())
    if spec.get("schemaVersion") != 1 or spec.get("dpi") != DPI or spec.get("rgb_tolerance") != RGB_TOLERANCE:
        raise ValueError("Unrecognized/potentially relaxed gate configuration")
    root = manifest_path.parent.resolve()
    results = {}
    formats, coverage = set(), set()
    failures = []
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
            "strict_percent_exclusive": STRICT_PERCENT, "failures": failures, "cases": results,
            "rejections": rejection_results}


def main():
    p = argparse.ArgumentParser()
    p.add_argument("manifest", type=Path)
    p.add_argument("output", type=Path)
    a = p.parse_args()
    a.output.mkdir(parents=True, exist_ok=True)
    try:
        result = audit(a.manifest.resolve(), a.output.resolve())
    except Exception as exc:
        result = {"passed": False, "error": str(exc)}
    (a.output/"matrix-results.json").write_text(json.dumps(result, indent=2, ensure_ascii=False))
    print(json.dumps(result, indent=2, ensure_ascii=False))
    return 0 if result["passed"] else 1

if __name__ == "__main__":
    sys.exit(main())
