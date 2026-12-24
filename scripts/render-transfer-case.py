"""Render trusted, fictional browser downloads and produce strict matrix evidence.

Never run this tool on untrusted files or native input source. It compiles only
the app's generated ZIP from the separately captured fixture browser run.
Use an isolated, offline environment; -no-shell-escape is not a sandbox.
"""
import argparse
import hashlib
import json
import re
from pathlib import Path
import shutil
import stat
import subprocess
import sys
import zipfile

from fidelity_gate import DPI, RGB_TOLERANCE


def evidence(root, filename):
    p = (root / filename).resolve()
    if not p.is_relative_to(root) or not p.is_file():
        raise ValueError("Missing evidence: " + filename)
    return {"path": filename, "sha256": hashlib.sha256(p.read_bytes()).hexdigest()}


def write_json(path, data):
    path.write_text(json.dumps(data, indent=2, ensure_ascii=False))


def run(args, cwd, log, timeout=120):
    with log.open("wb") as stdout:
        result = subprocess.run(args, cwd=cwd, stdout=stdout, stderr=subprocess.STDOUT,
                                timeout=timeout, check=False)
    if result.returncode:
        raise RuntimeError(f"{args[0]} failed ({result.returncode}); see {log.name}")


def version(command):
    return subprocess.check_output([command, "--version"], timeout=30, text=True,
                                   stderr=subprocess.STDOUT).splitlines()[0]


def unpack_generated_zip(path, dest):
    # Reject unexpected paths and symlinks rather than calling extractall.
    with zipfile.ZipFile(path) as archive:
        members = archive.infolist()
        if len(members) > 250 or sum(m.file_size for m in members) > 64*1024*1024:
            raise ValueError("Generated archive exceeds fixture bounds")
        for member in members:
            target = (dest / member.filename).resolve()
            if not target.is_relative_to(dest) or stat.S_ISLNK(member.external_attr >> 16):
                raise ValueError("Unsafe generated archive member")
            if member.is_dir():
                target.mkdir(parents=True, exist_ok=True)
            else:
                target.parent.mkdir(parents=True, exist_ok=True)
                with archive.open(member) as source, target.open("xb") as output:
                    shutil.copyfileobj(source, output)
    if not (dest / "main.tex").is_file():
        raise ValueError("Generated archive lacks main.tex")


def consistent_rasters(root, case, browser):
    b_hash=browser.get("browserExecutableSha256")
    if not isinstance(b_hash,str) or not re.fullmatch(r"[a-f0-9]{64}",b_hash):
        raise ValueError("Fresh editor browser executable SHA-256 is required")
    documents={"reference":case["source_reference_pdf"]}
    for output in case["outputs"]:
        documents[output["format"]]=output["rendered_pdf"]
    for descriptor in documents.values():
        if evidence(root,descriptor["path"])!=descriptor:
            raise ValueError("Consistent raster expected PDF bytes changed before launch")
    request=dict(policy="chromium-pdfjs-96dpi-srgb-v1",dpi=DPI,rgb_tolerance=RGB_TOLERANCE,
                 browser=dict(version=browser["browser"],executable_sha256=b_hash),documents=documents)
    path=root/"consistent-raster-request.json"
    with path.open("x") as out:
        json.dump(request,out,indent=2)
    script=Path(__file__).with_name("capture-consistent-raster.mjs")
    run(["node",str(script),str(root)],root,root/"consistent-raster.log",timeout=240)
    result_ref=evidence(root,"consistent-raster/evidence.json")
    result=json.loads((root/result_ref["path"]).read_text())
    if (result.get("policy"),result.get("dpi"),result.get("rgb_tolerance"),result.get("browser"))!=(
            request["policy"],DPI,RGB_TOLERANCE,request["browser"]):
        raise ValueError("Consistent raster policy or browser mismatch")
    if set(result["documents"])!=set(documents):
        raise ValueError("Consistent raster PDF inventory mismatch")
    for key,pdf in documents.items():
        row=result["documents"][key]
        if row["pdf"]!=pdf or evidence(root,pdf["path"])!=pdf:
            raise ValueError("Consistent raster PDF differs from exact input")
        if not row["pages"] or any(evidence(root,p["raster"]["path"])!=p["raster"] for p in row["pages"]):
            raise ValueError("Consistent raster page evidence missing or changed")
    return result,result_ref


def verify_implicit_zip_terminal(path, reference):
    """Pinned dense ZIP regression: real input EOF has three natural lines.
    This is an additional structural assertion, not a raster tolerance."""
    import fitz

    def terminal(pdf):
        with fitz.open(pdf) as doc:
            lines = []
            for block in doc[-1].get_text("dict")["blocks"]:
                for line in block.get("lines", []):
                    spans = line["spans"]
                    if spans:
                        lines.append((spans[0]["origin"][1], spans[0]["origin"][0],
                                      "".join(s["text"] for s in spans)))
            groups = []
            for baseline, x, text in sorted(lines):
                if groups and abs(groups[-1][0] - baseline) <= .1:
                    groups[-1][1].append((x, text))
                else:
                    groups.append((baseline, [(x, text)]))
            rows = [" ".join(" ".join(t.strip() for _, t in sorted(parts)).split())
                    for _, parts in groups]
            start = next((i for i, row in enumerate(rows)
                          if row.startswith("Organized six fictional analyst workshops")), None)
            return rows[start:] if start is not None else []

    expected = terminal(reference)
    if len(expected) != 3 or expected[-1] != "datasets.":
        raise ValueError("Pinned independent ZIP reference no longer has its verified three-line terminal")
    actual = terminal(path)
    if actual != expected:
        raise ValueError("Implicit ZIP EOF terminal changed native source line membership")


def capture(root):
    spec = json.loads((root/"source.json").read_text())
    browser = json.loads((root/"browser-evidence.json").read_text())
    if spec.get("fictional") is not True:
        raise ValueError("Only trusted fictional fixtures")
    src, ref = evidence(root, spec["source_input"]), evidence(root, "reference.pdf")
    if src["sha256"] != spec["source_sha256"] or ref["sha256"] != spec["reference_sha256"]:
        raise ValueError("Input evidence hash mismatch")
    preview = evidence(root, "preview.json")
    if preview["sha256"] != browser["previewSha256"]:
        raise ValueError("Preview hash mismatch")
    fixture = evidence(root, "fixture.json")
    rasters = [evidence(root,f"preview-{i}.png") for i in range(1,browser["pages"]+1)]
    if fixture["sha256"] != browser["fixtureSha256"] or [r["sha256"] for r in rasters] != browser["previewRasterSha256"]:
        raise ValueError("Saved fixture or raster hash mismatch")
    rev = browser["revision"]
    case = dict(id=spec["id"], source_format=spec["source_format"], source_input=src,
                source_reference_pdf=ref, browser_evidence=evidence(root,"browser-evidence.json"), provenance=spec["provenance"], coverage=spec["coverage"],
                saved_fixture=fixture, saved_preview=dict(metadata=preview,rasters=rasters),outputs=[])
    manifest = dict(schemaVersion=1,dpi=DPI,rgb_tolerance=RGB_TOLERANCE,cases=[case],rejections=[])
    successes = []
    failures = []
    seen=set()
    expected = {"pdf": "export.pdf", "latex-zip": "export.zip", "docx": "export.docx"}
    for row in browser["downloads"]:
        kind, filename = row["format"], row["file"]
        try:
            if expected.get(kind) != filename:
                raise ValueError("Unexpected generated artifact path")
            if kind in seen or row["revision"] != rev:
                raise ValueError("Duplicate format or stale revision")
            seen.add(kind)
            artifact = evidence(root, filename)
            if artifact["sha256"] != row["sha256"]:
                raise ValueError("Download hash mismatch")
            if kind=="pdf":
                renderer, ver, rendered = "pdf", "Direct browser download; Chromium "+browser["browser"], artifact
            elif kind=="latex-zip":
                renderer, ver = "lualatex", version("lualatex")
                dest=root/"native-latex"
                dest.mkdir()
                unpack_generated_zip(root/filename,dest)
                # Never run the imported standalone TeX or ZIP.
                run(["lualatex","-no-shell-escape","-interaction=nonstopmode","-halt-on-error","main.tex"],dest,root/"lualatex.log")
                rendered=evidence(root,"native-latex/main.pdf")
            elif kind=="docx":
                run([sys.executable,str(Path(__file__).with_name("validate-docx-structure.py")),str(root/filename)],root,root/"docx-validation.log")
                renderer, ver = "libreoffice", version("soffice")
                dest=root/"native-word"
                dest.mkdir()
                run(["soffice","-env:UserInstallation="+(dest/"profile").as_uri(),"--headless",
                     "--convert-to","pdf","--outdir",str(dest),str(root/filename)],dest,root/"libreoffice.log")
                rendered=evidence(root,"native-word/"+Path(filename).with_suffix(".pdf").name)
            else:
                raise ValueError("Unexpected export format")
            if spec["id"] == "fictional-finops-10y-zip":
                verify_implicit_zip_terminal(root/rendered["path"], root/ref["path"])
            case["outputs"].append(dict(format=kind,revision=rev,renderer=renderer,
                renderer_version=ver,artifact=artifact,rendered_pdf=rendered,selection={"kind":"same-as-saved"}))
            successes.append(kind)
        except (OSError, ValueError, RuntimeError, subprocess.SubprocessError, zipfile.BadZipFile) as exc:
            failures.append(dict(format=kind,error=str(exc)))
    if seen != {"pdf","latex-zip","docx"}:
        failures.append(dict(error="Not all required browser downloads observed"))
    try:
        case["consistent_raster"],case["consistent_raster_evidence"]=consistent_rasters(root,case,browser)
    except (OSError, ValueError, RuntimeError, KeyError, subprocess.SubprocessError) as exc:
        failures.append(dict(stage="consistent-raster",error=str(exc)))
    write_json(root/"manifest.json",manifest)
    write_json(root/"native-results.json",dict(successes=successes,failures=failures))
    return 1 if failures else 0


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("case",type=Path)
    p.add_argument("--trusted-fictional-downloads",action="store_true",required=True,
                   help="Confirm generated fixture outputs only, native execution offline")
    a=p.parse_args()
    return capture(a.case.resolve())


if __name__=="__main__":
    sys.exit(main())
