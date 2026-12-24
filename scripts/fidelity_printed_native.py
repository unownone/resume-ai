"""Independent printed PDF to native-export gate for an exact saved revision.

The caller has already validated artifact SHA-256, browser download and
consistent Chromium raster evidence, and inspected PDF/native structures.
No manifest field selects a reference: only the actual downloaded PDF can
anchor this additional comparison. The original editor-view gate is separate.
"""
from fidelity_gate import compare_documents, DPI, RGB_TOLERANCE, STRICT_PERCENT

NATIVE_FORMATS = {"docx": "libreoffice", "latex-zip": "lualatex"}


def compare_printed_native(outputs, revision, diff_dir=None):
    """Compare independently bound downloaded PDF and native renderer artifacts.

    Each output is a record containing its verified manifest, rendered PDF
    path, independently extracted/bound page evidence and (for Word only)
    exact editable OOXML half-point size evidence. Missing or aliased evidence
    is red; there is never a PDF-to-itself comparison.
    """
    comparisons = {}
    errors = []
    printed = outputs.get("pdf")
    if not printed:
        errors.append("Actual downloaded saved-revision PDF missing")
    else:
        p = printed["manifest"]
        if (p["revision"] != revision or p["renderer"] != "pdf"
                or p["selection"]["kind"] != "same-as-saved"
                or p["artifact"] != p["rendered_pdf"] or not printed["pages"]):
            errors.append("Downloaded PDF is not an exact same-revision print reference")
    for kind, renderer in NATIVE_FORMATS.items():
        native = outputs.get(kind)
        if errors:
            comparisons[kind] = {"passed": False, "error": errors[0]}
            continue
        if not native:
            comparisons[kind] = {"passed": False, "error": "Native render missing"}
            continue
        n = native["manifest"]
        if (n["revision"] != revision or n["renderer"] != renderer
                or not n["renderer_version"] or n["selection"]["kind"] != "same-as-saved"):
            comparisons[kind] = {"passed": False, "error": "Native render is not bound to the same saved revision and selection"}
            continue
        if (native["rendered_pdf"] == printed["rendered_pdf"]
                or n["rendered_pdf"]["sha256"] == p["rendered_pdf"]["sha256"]
                or n["artifact"] == n["rendered_pdf"]
                or {page["raster"] for page in native["pages"]} & {page["raster"] for page in printed["pages"]}):
            comparisons[kind] = {"passed": False, "error": "Native evidence aliases the downloaded PDF instead of independently rendering the native artifact"}
            continue
        sizes = native.get("word_sizes")
        if kind == "docx" and (sizes is None or len(sizes) != len(native["pages"])):
            comparisons[kind] = {"passed": False, "error": "Editable Word half-point evidence missing"}
            continue
        result = compare_documents(printed["pages"], native["pages"], diff_dir,
            f"printed-pdf-to-{kind}", require_styles=True,
            word_half_point_pages=sizes if kind == "docx" else None)
        result["evidence"] = dict(revision=revision, selection="same-as-saved",
            printed_pdf=p["artifact"], native_artifact=n["artifact"],
            native_rendered_pdf=n["rendered_pdf"], native_renderer=renderer,
            native_renderer_version=n["renderer_version"])
        comparisons[kind] = result
    return dict(passed=not errors and all(c["passed"] for c in comparisons.values()),
                dpi=DPI, rgb_tolerance=RGB_TOLERANCE,
                strict_percent_exclusive=STRICT_PERCENT, errors=errors, comparisons=comparisons)
