import fitz,hashlib,json,pathlib,re,sys
from PIL import Image,ImageChops
root=pathlib.Path(sys.argv[1])
source=root/"fictional-public-layout.pdf"
required=["Avery Linden","Portfolio","Education","Northbank Polytechnic","Bachelor of Engineering",
"Experience","Stonebridge Robotics","Backend Engineer","Built fictional telemetry pipelines.",
"Reduced fictional queue latency.","Projects","Weather Archive","Published a fictional weather dataset."]
def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()
def text_ok(value):
    offset=0
    for item in required:
        i=re.sub(r"\s+"," ",value).lower().find(item.lower(),offset)
        if i<0:return False
        offset=i+len(item)
    return True
def links(pdf):return [[i,a["uri"]] for i,p in enumerate(pdf,1) for a in p.get_links() if "uri" in a]
def raster(p):
    m=p.get_pixmap(matrix=fitz.Matrix(96/72,96/72),alpha=False)
    return Image.frombytes("RGB",(m.width,m.height),m.samples)
def ratio(a,b):
    if not a or not b:return {"pass":False,"reason":"missing page"}
    a,b=raster(a),raster(b)
    if a.size!=b.size:return {"pass":False,"sizes":[a.size,b.size]}
    r,g,b=ImageChops.difference(a,b).split()
    count=a.width*a.height-ImageChops.lighter(ImageChops.lighter(r,g),b).histogram()[0]
    return {"pass":count*10<a.width*a.height,"fraction":count/(a.width*a.height)}
src=fitz.open(source)
assert text_ok(" ".join(p.get_text() for p in src))
expected=links(src)
assert expected==[[1,"https://example.com/avery-layout"]]
assert len(src)==1
results={}
for lane in ("latex","pdf"):
    path=root/(lane+"-final.pdf")
    ppath=root/(lane+"-preview.json")
    if not path.exists() or not ppath.exists():
        error=root/(lane+"-error.txt")
        results[lane]={"pass":False,"reason":error.read_text() if error.exists() else "required artifact missing"};continue
    output=fitz.open(path)
    preview=json.loads(ppath.read_text())
    visual=[ratio(src[i] if i<len(src) else None,output[i] if i<len(output) else None) for i in range(max(len(src),len(output)))]
    report=dict(revision=preview["revision"],sourceSha256=sha(source),artifactSha256=sha(path),browser=preview["chromium"],
      sourcePages=len(src),previewPages=len(preview["pages"]),exportPages=len(output),
      sourcePaperPt=[list(p.rect)[2:] for p in src],exportPaperPt=[list(p.rect)[2:] for p in output],
      previewText=text_ok(" ".join(p["text"] for p in preview["pages"])),exportText=text_ok(" ".join(p.get_text() for p in output)),
      previewLinks=[[i,l["target"]] for i,p in enumerate(preview["pages"],1) for l in p["links"]],
      exportLinks=links(output),sourceLinks=expected,exactRaster96=visual)
    report["pass"]=report["previewText"] and report["exportText"] and report["previewLinks"]==expected==report["exportLinks"] and all(x["pass"] for x in visual)
    results[lane]=report
(root/"layout-lanes.json").write_text(json.dumps(results,indent=2))
print(json.dumps(results))
assert all(row.get("exportPaperPt")==[[612.0,792.0]] and row.get("exportPages")==1 and row.get("previewPages")==1 for row in results.values()), "Named paper did not survive import and export"
print("Both real raw routes retained Letter geometry.")
raise SystemExit(not all(row["pass"] for row in results.values()))
