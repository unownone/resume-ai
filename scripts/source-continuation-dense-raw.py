"""Compare dense authored source to actual browser-downloaded PDF, without alignment."""
import json, pathlib, re, sys
import fitz
from PIL import Image,ImageChops

root=pathlib.Path(sys.argv[1])
data=json.loads((root/"capture.json").read_text())
src,out=[fitz.open(root/name) for name in ("reference.pdf","imported.pdf")]
def placements(pages):
    return {int(v):page for page,text in enumerate(pages,1) for v in re.findall(r"Project sample ([0-9]{2})",text)}
def raster(page):
    p=page.get_pixmap(matrix=fitz.Matrix(96/72,96/72),alpha=False)
    return Image.frombytes("RGB",(p.width,p.height),p.samples)
def visual(a,b):
    if not a or not b:return {"pass":False,"problem":"missing page"}
    a,b=raster(a),raster(b)
    if a.size!=b.size:return {"pass":False,"sizes":[a.size,b.size]}
    r,g,b_=ImageChops.difference(a,b).split()
    equal=ImageChops.lighter(ImageChops.lighter(r,g),b_).histogram()[0]
    changed=1-equal/(a.width*a.height)
    return {"changedFraction":changed,"pass":changed<.10}
def fonts(pdf,name):
    return [dict(page=i,font=s["font"],size=round(s["size"],3),color=s["color"],origin=s["origin"])
      for i,p in enumerate(pdf,1) for b in p.get_text("dict")["blocks"] for line in b.get("lines",[])
      for s in line["spans"] if name in s["text"]]
def links(pdf):
    return [{"page":i,"uri":link["uri"]} for i,p in enumerate(pdf,1) for link in p.get_links() if "uri" in link]
orig,export,preview=[placements(texts) for texts in ([p.get_text() for p in src],[p.get_text() for p in out],data["pageTexts"])]
def evidence_note(id):
    return next(("".join(run["text"] for run in row["runs"]) for row in data["evidence"]["rows"] if row["sourceId"]==id),None)
report={"eligible":data["eligible"],"anchor":data["anchor"],"revision":data["revision"],
 "counts":{"source":len(src),"preview":len(data["pageTexts"]),"export":len(out)},
 "notes":{"source":len(orig),"preview":len(preview),"export":len(export),
   "missing":sorted(orig.keys()-export.keys()),"extra":sorted(export.keys()-orig.keys()),
   "pageChanges":[[n,orig[n],export[n]] for n in sorted(orig.keys()&export.keys()) if orig[n]!=export[n]],
   "note38":[orig.get(38),preview.get(38),export.get(38)]},
 "extractedPageStarts":[[p,next("".join(run["text"] for run in row["runs"]) for row in data["evidence"]["rows"] if row["page"]==p)] for p in (1,2)],
 "anchorText":[next((n["text"] for n in data["children"] if n["id"]==data["anchor"][key]),None) for key in ("beforeId","afterId")] if data["anchor"] else None,
 "links":{"source":links(src),"export":links(out)},
 "header":{"source":fonts(src,"Alex Fidelity"),"export":fonts(out,"Alex Fidelity")},
 "rawKinds":sorted(set(x["kind"] for x in data["evidence"]["rows"])),
 "exactRaster96":[visual(src[i] if i<len(src) else None,out[i] if i<len(out) else None) for i in range(max(len(src),len(out)))]}
(root/"dense-raw-metrics.json").write_text(json.dumps(report,indent=2))
print("Dense raw metrics:",json.dumps(report))
assert orig.keys()==export.keys()==preview.keys(),"Dense notes missing or added"
assert {(v["uri"]) for v in links(src)}=={v["uri"] for v in links(out)},"Source link changed"
assert len(src)==len(out)==len(data["pageTexts"])==2,"Raw continuation introduced an extra page"
print("Dense no-extra-page regression passed; strict comparison evaluated separately.")
assert all(x["pass"] for x in report["exactRaster96"]),"Dense strict raster comparison failed"
