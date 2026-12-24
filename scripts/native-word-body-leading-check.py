#!/usr/bin/env python3
"""Native regression for explicit safe body pitch, not a full-corpus pass."""
import argparse
import hashlib
import json
import pathlib
import subprocess
import tempfile
import fitz

root=pathlib.Path(__file__).resolve().parent.parent
parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument("--soffice",default="soffice")
args=parser.parse_args()
source_path=root/"test/fixtures/fictional-transfer-corpus/fictional-finops-10y/source.pdf"
raw=source_path.read_bytes()
assert hashlib.sha256(b"blob "+str(len(raw)).encode()+b"\0"+raw).hexdigest()=="6b714a20dc38fe632495c6ae3e0f70dd42eedf3722fb2dd6d2c1496cc136a56a"
text=("Ten years improving reporting reliability, risk controls and cross-functional financial operations. "
      "Combines hands-on analytical work with pragmatic process leadership, coaching and governance. These results are fictional")
def pitches(doc):
    lines={}
    for b in doc[0].get_text("dict")["blocks"]:
        for l in b.get("lines",[]):
            spans=l["spans"];s="".join(t["text"] for t in spans)
            if s.startswith(("Ten years improving","financial operations.","process leadership,")):
                lines[s.split()[0]]=spans[0]["origin"][1]
    assert len(lines)==3,lines
    y=sorted(lines.values())
    return [y[1]-y[0],y[2]-y[1]]
with tempfile.TemporaryDirectory(prefix="resume-ai-native-body-") as d:
    path=pathlib.Path(d)
    node_script="""
      import {writeFileSync} from 'node:fs';
      import {encodeResumeDocx} from './packages/word/export.ts';
      const dir=process.argv[1],text=process.argv[2];
      const draft={design:{paper:"A4",marginLeft:42.85,marginRight:42.85,font:"Noto Sans",size:9.9626,gap:2,
         flowPlan:[{mode:"single",blocks:["body"],newPage:false}]},
         children:[{id:"body",type:"paragraph",text,typography:{font:"Noto Sans",size:9.9626,weight:400,lineHeight:1.2,spaceBefore:0}}]};
      writeFileSync(dir+'/candidate.docx',encodeResumeDocx(draft).bytes);
      delete draft.design.flowPlan;
      writeFileSync(dir+'/control.docx',encodeResumeDocx(draft).bytes);
    """
    subprocess.run(["node","--input-type=module","-e",node_script,str(path),text],cwd=root,check=True)
    subprocess.run([args.soffice,f"-env:UserInstallation={(path/'lo-profile').as_uri()}","--headless","--convert-to","pdf","--outdir",str(path),str(path/"candidate.docx"),str(path/"control.docx")],check=True,timeout=120)
    with fitz.open(source_path) as source,fitz.open(path/"candidate.pdf") as candidate,fitz.open(path/"control.pdf") as control:
        expected=pitches(source);actual=pitches(candidate);baseline=pitches(control)
        print(json.dumps({"sourcePitch":expected,"candidatePitch":actual,"controlPitch":baseline},indent=2))
        assert len(candidate)==len(control)==1
        assert " ".join(candidate[0].get_text().split())==" ".join(control[0].get_text().split())==text
        assert max(abs(a-b) for a,b in zip(expected,actual))<.12
        assert min(abs(a-b) for a,b in zip(expected,baseline))>1
        print("Native editable body pitch improved without text loss.")
