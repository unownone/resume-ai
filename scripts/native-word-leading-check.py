#!/usr/bin/env python3
"""Narrow native regression for source-bound leading, independent of full matrix.
Needs Node, PyMuPDF and an actual LibreOffice/soffice. No gate relaxation.
"""
import argparse
import hashlib
import json
import pathlib
import subprocess
import tempfile
import fitz

root = pathlib.Path(__file__).resolve().parent.parent
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--soffice", default="soffice")
args = parser.parse_args()
reference = root / "test/fixtures/fictional-transfer-corpus/fictional-finops-10y/source.pdf"
data = reference.read_bytes()
source_hash = hashlib.sha256(b"blob " + str(len(data)).encode() + b"\0" + data).hexdigest()
assert source_hash == "6b714a20dc38fe632495c6ae3e0f70dd42eedf3722fb2dd6d2c1496cc136a56a"
labels = ("JORDAN EXAMPLE", "Senior Financial Operations Lead")
def locate(doc):
    rows = []
    for label in labels:
        found = [(s["origin"][1], s["bbox"], s["font"]) for b in doc[0].get_text("dict")["blocks"] for l in b.get("lines", []) for s in l["spans"] if s["text"]==label]
        assert len(found) == 1, (label, found)
        rows.append(found[0])
    return rows
def ink_bands(doc):
    # Diagnostic glyph-gap measurement, not the full-page fidelity gate.
    # Identical 288 dpi raster crop on each source and native render.
    pm = doc[0].get_pixmap(matrix=fitz.Matrix(4,4),clip=fitz.Rect(42,30,280,76),alpha=False)
    stride=pm.stride; data=pm.samples
    out=[]
    for y in range(pm.height):
        if any(min(data[i:i+3])<200 for i in range(y*stride,y*stride+pm.width*3,3)):
            if not out or y!=out[-1][1]+1:out.append([y,y])
            else:out[-1][1]=y
    return [(30+a/4,30+(b+1)/4) for a,b in out]
with tempfile.TemporaryDirectory(prefix="resume-ai-native-leading-") as tmp:
    path=pathlib.Path(tmp)
    node_script = """
      import {writeFileSync} from 'node:fs';
      import {reviewedLeadingFixture} from './test/fixtures/word-reviewed-leading.mjs';
      import {encodeResumeDocx} from './packages/word/export.ts';
      const dir=process.argv[1],draft=reviewedLeadingFixture();
      writeFileSync(dir+'/candidate.docx',encodeResumeDocx(draft).bytes);
      delete draft.design.flowPlan[0].firstDisplayBox;
      writeFileSync(dir+'/control.docx',encodeResumeDocx(draft).bytes);
    """
    subprocess.run(["node","--input-type=module","-e",node_script,str(path)],cwd=root,check=True)
    subprocess.run([args.soffice,f"-env:UserInstallation={(path/'lo-profile').as_uri()}","--headless","--convert-to","pdf","--outdir",str(path),str(path/"candidate.docx"),str(path/"control.docx")],check=True,timeout=120)
    with fitz.open(reference) as source, fitz.open(path/"candidate.pdf") as candidate, fitz.open(path/"control.pdf") as control:
        assert len(candidate)==len(control)==1
        assert abs(candidate[0].rect.width-source[0].rect.width)<.1
        assert abs(candidate[0].rect.height-source[0].rect.height)<.1
        measured=[locate(doc) for doc in (source,candidate,control)]
        baseline_ref=[r[0] for r in measured[0]]
        errors=[[abs(row[0]-want) for row,want in zip(rows,baseline_ref)] for rows in measured[1:]]
        bands=[ink_bands(doc) for doc in (source,candidate,control)]
        print(json.dumps({"sourceBaselines":baseline_ref,"candidateBaselines":[r[0] for r in measured[1]],"controlBaselines":[r[0] for r in measured[2]],"candidateErrors":errors[0],"controlErrors":errors[1],"inkBands":bands},indent=2))
        assert max(errors[0])<=.25
        assert sum(errors[0])<sum(errors[1])*.1
        assert len(bands[1])==2 and bands[1][1][0]-bands[1][0][1]>=1
        assert all(r[2] == want[2] for r,want in zip(measured[1],measured[0]))
        assert candidate[0].get_links() and candidate[0].get_links()[0].get("uri")=="mailto:jordan@example.test"
        assert candidate[0].get_text() == control[0].get_text()
        print("Native source-reviewed first display pair passed (narrow diagnostic, not full matrix).")
