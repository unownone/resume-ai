"""Fail-closed evidence checks for the reviewed same-Chromium PDF raster policy.

Only the raster paths change in comparisons. Source/native PDF bytes and
independent structural/style extraction stay exactly the same.
"""
import hashlib
import json
import math
import re
from pathlib import Path
from PIL import Image

POLICY = "chromium-pdfjs-96dpi-srgb-v1"
DPI = 96
TOLERANCE = 0


def valid_hash(value):
    return isinstance(value, str) and bool(re.fullmatch(r"[a-f0-9]{64}", value))


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def positive_int(n):
    return type(n) is int and n > 0


def validate_policy(root, case, resolve_evidence, *, module_root=None):
    policy = case.get("consistent_raster")
    if not isinstance(policy, dict) or policy.get("policy") != POLICY or type(policy.get("dpi")) is not int or policy.get("dpi") != DPI or type(policy.get("rgb_tolerance")) is not int or policy.get("rgb_tolerance") != TOLERANCE:
        raise ValueError("Missing or unrecognized consistent Chromium raster proof")
    if set(policy) != {"policy","dpi","rgb_tolerance","browser","pdfjs","documents"}:
        raise ValueError("Unexpected consistent raster policy fields")
    browser = policy["browser"]
    renderer = policy["pdfjs"]
    if not isinstance(browser, dict) or set(browser) != {"version","executable_sha256"} or not isinstance(browser["version"],str) or not browser["version"] or not valid_hash(browser["executable_sha256"]):
        raise ValueError("Browser raster identity missing")
    if not isinstance(renderer, dict) or set(renderer) != {"version","module_sha256","worker_sha256","assets"} or not valid_hash(renderer["module_sha256"]) or not valid_hash(renderer["worker_sha256"]):
        raise ValueError("PDF.js raster identity missing")
    # Match the actual locked dependency used by this checkout, not just
    # self-reported strings in the run. The browser identity is independently
    # recorded by the owner capture and the raster capture.
    repo = Path(__file__).resolve().parent.parent if module_root is None else Path(module_root)
    package_dir = repo/"node_modules/pdfjs-dist"
    package = json.loads((package_dir/"package.json").read_text())
    lock = json.loads((repo/"package-lock.json").read_text())
    locked = lock["packages"]["node_modules/pdfjs-dist"]["version"]
    if renderer["version"] != package["version"] or renderer["version"] != locked or renderer["module_sha256"] != sha(package_dir/"build/pdf.min.mjs") or renderer["worker_sha256"] != sha(package_dir/"build/pdf.worker.min.mjs"):
        raise ValueError("Consistent raster PDF.js version or module hash mismatch")
    assets=renderer["assets"]
    if not isinstance(assets,list) or len(assets)>200:raise ValueError("Invalid PDF.js auxiliary asset inventory")
    seen=set()
    for entry in assets:
        if not isinstance(entry,dict) or set(entry)!={"name","sha256"} or not valid_hash(entry["sha256"]) or not isinstance(entry["name"],str) or not (entry["name"] in {"build/pdf.min.mjs","build/pdf.worker.min.mjs"} or re.fullmatch(r"(?:cmaps|standard_fonts|iccs|wasm)/[A-Za-z0-9_.-]+",entry["name"])) or entry["name"] in seen:
            raise ValueError("Unrecognized or duplicated PDF.js auxiliary asset")
        path=(package_dir/entry["name"]).resolve()
        if not path.is_relative_to(package_dir.resolve()) or sha(path)!=entry["sha256"]:raise ValueError("PDF.js auxiliary asset hash mismatch")
        seen.add(entry["name"])
    if not {"build/pdf.min.mjs","build/pdf.worker.min.mjs"}<=seen:raise ValueError("Required PDF.js module/worker asset evidence missing")
    sidecar=resolve_evidence(root,case["consistent_raster_evidence"])
    case_dir=resolve_evidence(root,case["source_reference_pdf"]).parent
    if sidecar!=case_dir/"consistent-raster/evidence.json":raise ValueError("Raster sidecar outside case")
    def rebase(value):
        if isinstance(value,list):return [rebase(v) for v in value]
        if not isinstance(value,dict):return value
        if set(value)=={"path","sha256"}:
            path=resolve_evidence(case_dir,value)
            return {"path":str(path.relative_to(root)),"sha256":value["sha256"]}
        return {k:rebase(v) for k,v in value.items()}
    if rebase(json.loads(sidecar.read_text()))!=policy:raise ValueError("Consistent raster sidecar does not match manifest")
    owner = json.loads(resolve_evidence(root,case["browser_evidence"]).read_text())
    fixture = json.loads(resolve_evidence(root,case["saved_fixture"]).read_text())
    if owner.get("browser") != browser["version"] or owner.get("browserExecutableSha256") != browser["executable_sha256"] or owner.get("revision") != fixture["revision"]:
        raise ValueError("Preview and raster browser identity or revision differs")
    if owner.get("fixtureSha256") != case["saved_fixture"]["sha256"] or owner.get("previewSha256") != case["saved_preview"]["metadata"]["sha256"] or owner.get("previewRasterSha256") != [r["sha256"] for r in case["saved_preview"]["rasters"]] or owner.get("pages") != len(case["saved_preview"]["rasters"]):
        raise ValueError("Browser source preview evidence differs")
    downloads=owner.get("downloads")
    if not isinstance(downloads,list) or len(downloads)!=3 or {d.get("format") for d in downloads}!={"pdf","latex-zip","docx"} or any(d.get("revision")!=fixture["revision"] or not valid_hash(d.get("sha256")) for d in downloads):
        raise ValueError("Exact three-format browser downloads missing")
    actual={d["format"]:d["sha256"] for d in downloads}
    expected={"reference":case["source_reference_pdf"]}
    for out in case["outputs"]:
        kind=out["format"]
        if kind not in actual or out["artifact"]["sha256"]!=actual[kind] or kind in expected:
            raise ValueError("Native render does not bind to the actual browser download")
        expected[kind]=out["rendered_pdf"]
    documents=policy["documents"]
    if not isinstance(documents,dict) or set(documents)!=set(expected):
        raise ValueError("Consistent raster document inventory differs from available exact PDFs")
    used={resolve_evidence(root,r) for r in case["saved_preview"]["rasters"]}
    reserved={resolve_evidence(root,r) for r in expected.values()}
    for label,ref in expected.items():
        doc=documents[label]
        if not isinstance(doc,dict) or set(doc)!={"pdf","pages"} or doc["pdf"]!=ref:
            raise ValueError("Consistent raster PDF hash/path mismatch")
        resolve_evidence(root,doc["pdf"])
        if not isinstance(doc["pages"],list) or not doc["pages"]:
            raise ValueError("Missing consistent raster page evidence")
        for i,page in enumerate(doc["pages"],1):
            if not isinstance(page,dict) or set(page)!={"page","size_pt","width","height","raster"}:
                raise ValueError("Invalid consistent raster page fields")
            raster=resolve_evidence(root,page["raster"])
            if raster != case_dir/"consistent-raster"/f"{label}-{i}.png" or raster in used or raster in reserved:
                raise ValueError("Reused consistent raster artifact")
            used.add(raster)
    return documents


def bind_rasters(root, documents, label, structural_pages, resolve_evidence):
    entries=documents[label]["pages"]
    if len(entries)!=len(structural_pages) or not entries:
        raise ValueError("Consistent raster page count differs")
    out=[]
    for i,(entry,page) in enumerate(zip(entries,structural_pages),1):
        size=entry["size_pt"]
        if entry["page"]!=i or type(entry["page"]) is not int or not isinstance(size,list) or len(size)!=2 or any(type(s) not in (int,float) or not math.isfinite(s) or s<=0 or abs(s-p)>=.1 for s,p in zip(size,page["size"])):
            raise ValueError("Consistent raster page number or physical size differs")
        width,height=entry["width"],entry["height"]
        if not positive_int(width) or not positive_int(height) or width!=math.ceil(size[0]*DPI/72-1e-8) or height!=math.ceil(size[1]*DPI/72-1e-8):
            raise ValueError("Consistent raster dimensions differ from physical 96 DPI page")
        path=resolve_evidence(root,entry["raster"])
        with Image.open(path) as image:
            if image.format!="PNG" or image.size!=(width,height) or image.mode not in ("RGB","RGBA") or image.mode=="RGBA" and image.getchannel("A").getextrema()!=(255,255):
                raise ValueError("Consistent raster must be opaque PNG at exact physical dimensions")
        out.append({**page,"raster":path})
    return out
