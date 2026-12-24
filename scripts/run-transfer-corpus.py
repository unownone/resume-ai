"""Replay pinned fictional case inputs through the real dashboard and local native tools.

All input/ref hashes must match the independently authored input manifest.
No generated output is ever used as a reference. Native execution is limited to
trusted app-generated downloads, so run the helper in an isolated offline environment.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys

from fidelity_gate import DPI, RGB_TOLERANCE
from historical_fixture_fonts import historical_review

REPO=Path(__file__).resolve().parent.parent


def write(path,payload):
    path.write_text(json.dumps(payload,indent=2,ensure_ascii=False)+"\n")


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def pin(source_root, descriptor, destination):
    source=(source_root/descriptor["path"]).resolve()
    if not source.is_relative_to(source_root) or not source.is_file() or digest(source)!=descriptor["sha256"]:
        raise ValueError("Pinned source artifact is missing or changed: "+str(source))
    shutil.copyfile(source,destination)
    if digest(destination)!=descriptor["sha256"]:
        raise ValueError("Copied artifact differs from source")


def run(command, log, env=None):
    with log.open("wb") as output:
        result=subprocess.run(command,cwd=REPO,env=env,stdout=output,stderr=subprocess.STDOUT,check=False)
    return result.returncode


def failure_manifest(case, stage, returncode):
    # A missing capture cannot disappear just because another case covers its format.
    spec=json.loads((case/"source.json").read_text())
    report=case/"runner-failure.json"
    write(report,dict(reason=f"{stage} runner failed ({returncode}); inspect logs",stage=stage,returncode=returncode))
    def ref(path):
        return dict(path=path,sha256=digest(case/path))
    write(case/"manifest.json",dict(schemaVersion=1,dpi=DPI,rgb_tolerance=RGB_TOLERANCE,cases=[],
        rejections=[],blocked_cases=[dict(id=spec["id"],source_format=spec["source_format"],
            source_input=ref(spec["source_input"]),source_reference_pdf=ref("reference.pdf"),report=ref(report.name))]))


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("input_manifest",type=Path)
    p.add_argument("output",type=Path)
    p.add_argument("--trusted-fictional-downloads",action="store_true",required=True)
    p.add_argument("--case",action="append",default=[],help="Target only specific IDs; partial run is not acceptance")
    a=p.parse_args()
    manifest=a.input_manifest.resolve()
    root=manifest.parent
    output=a.output.resolve()
    if output.is_relative_to(REPO) or output.is_relative_to(root):
        raise ValueError("Use a fresh external output directory")
    spec=json.loads(manifest.read_text())
    if spec!=json.loads((REPO/"test/fixtures/fictional-resume-input-manifest.json").read_text()):
        raise ValueError("Input manifest differs from repository-pinned independent corpus")
    # Fail before starting a browser/native job if any selected source bytes differ.
    for entry in spec["cases"]:
        if a.case and entry["id"] not in a.case:continue
        for key in ["source_input","source_reference_pdf"]:
            descriptor=entry[key];path=(root/descriptor["path"]).resolve()
            if not path.is_relative_to(root) or not path.is_file() or digest(path)!=descriptor["sha256"]:
                raise ValueError("Pinned source artifact missing or changed: "+str(path))
    if not a.case:
        for entry in spec["rejection_inputs"]:
            descriptor=entry["source_input"];path=(root/descriptor["path"]).resolve()
            if not path.is_relative_to(root) or not path.is_file() or digest(path)!=descriptor["sha256"]:
                raise ValueError("Pinned rejection input missing or changed: "+str(path))
    output.mkdir(parents=True,exist_ok=False)
    if spec["schemaVersion"]!=1 or not spec["kind"].startswith("inputs-only"):
        raise ValueError("Expected independently authored inputs-only manifest")
    shutil.copyfile(manifest,output/"input-manifest.json")
    for name in ["PROVENANCE.md","UPSTREAM-LICENSE.txt"]:
        if (root/name).is_file():
            shutil.copyfile(root/name,output/name)
    all_cases={item["id"]:item for item in spec["cases"]}
    if len(all_cases)!=len(spec["cases"]) or not all_cases:
        raise ValueError("Invalid duplicate or empty case list")
    if set(a.case)-all_cases.keys():
        raise ValueError("Unknown selected case")
    results=[]
    manifests=[]
    for cid,item in all_cases.items():
        if a.case and cid not in a.case:
            continue
        if not re.fullmatch(r"[a-z0-9][a-z0-9-]{0,79}",cid) or item["source_format"] not in {"pdf","tex","zip"}:
            raise ValueError("Invalid input case")
        print("Capturing",cid,flush=True)
        case=output/cid
        case.mkdir()
        filename="source."+item["source_format"]
        pin(root,item["source_input"],case/filename)
        pin(root,item["source_reference_pdf"],case/"reference.pdf")
        historical=historical_review(case/"reference.pdf",item["source_reference_pdf"]["sha256"],root, spec.get("font_provenance"),REPO/"packages/fonts/source-font-versions.json")
        write(case/"source.json",dict(fictional=True,id=cid,source_format=item["source_format"],
            source_input=filename,source_sha256=item["source_input"]["sha256"],
            reference_sha256=item["source_reference_pdf"]["sha256"],coverage=item["coverage"],
            provenance=item["provenance"],historical_font_review=historical))
        browser=run(["node","scripts/ci-browser.mjs","transfer-matrix-capture"],case/"browser.log",
                    env={**os.environ,"TRANSFER_CASE_DIR":str(case)})
        native=None
        if browser==0:
            native=run([sys.executable,"scripts/render-transfer-case.py",str(case),"--trusted-fictional-downloads"],
                       case/"native.log")
        if not (case/"manifest.json").is_file():
            failure_manifest(case,"browser" if browser else "native",browser or native)
        manifests.append(case/"manifest.json")
        results.append(dict(id=cid,browser=browser,native=native))
        write(output/"run.json",results)
    if not a.case:
        control=output/"rejections"
        control.mkdir()
        expected={"missing-required-asset":"missing-required-source.zip","hostile-archive":"hostile-traversal.zip"}
        seen=set()
        for item in spec["rejection_inputs"]:
            kind=item["kind"]
            if kind in seen or kind not in expected:
                raise ValueError("Unexpected rejection control")
            seen.add(kind)
            pin(root,item["source_input"],control/expected[kind])
        if seen!=expected.keys():
            raise ValueError("Missing rejection inputs")
        code=run(["node","scripts/ci-browser.mjs","transfer-rejections"],control/"browser.log",
                 env={**os.environ,"TRANSFER_REJECTIONS_DIR":str(control)})
        if (control/"manifest.json").is_file():
            manifests.append(control/"manifest.json")
        results.append(dict(id="rejections",browser=code))
    write(output/"run.json",results)
    combined=output/"manifest.json"
    code=run([sys.executable,"scripts/assemble-transfer-matrix.py",str(combined),*[str(m) for m in manifests]],output/"assemble.log")
    if code:
        return 1
    gate=run([sys.executable,"scripts/check-transfer-matrix.py",str(combined),str(output/"report")],output/"matrix.log")
    # Any partial run or failed adapter is red even when other evidence happens to pass.
    return 1 if a.case or gate or any(r["browser"] or r.get("native") for r in results) else 0


if __name__=="__main__":
    sys.exit(main())
