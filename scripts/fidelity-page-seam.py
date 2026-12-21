"""Author and check an independent two-page synthetic pagination seam."""
import argparse, json, pathlib, re
import fitz
from PIL import Image
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas
from fidelity_pixel_gate import changed_pixels

parser = argparse.ArgumentParser()
parser.add_argument("folder", type=pathlib.Path)
parser.add_argument("--check", action="store_true")
args = parser.parse_args()
root = args.folder / "seam"
target = "https://example.com/seam-proof"
if not args.check:
    root.mkdir(parents=True, exist_ok=True)
    draft = {"name":"Synthetic pagination seam","design":{"paper":"A4","font":"Inter","size":10,"gap":7,"margin":6,"align":"left","color":"#9c243a"},
             "children":[
               {"type":"header","id":"seam-name","text":"Alex Seam"},
               {"type":"section","id":"seam-first","text":"Experience","children":[{"type":"paragraph","id":"seam-summary","text":"Completed the sample workflow."}]},
               {"type":"section","id":"seam-education","text":"Education","pageBreakBefore":True,"children":[
                 {"type":"role","id":"seam-role","text":"Research Fellow","dates":"2022–2024"},
                 {"type":"paragraph","id":"seam-link","text":"[Research archive]("+target+")"}]}
             ]}
    (root/"import.json").write_text(json.dumps(draft))
    c = canvas.Canvas(str(root/"reference.pdf"), pagesize=A4, invariant=1)
    w,h = A4
    inset = 6*72/25.4
    def label(text,y,face="Helvetica",size=10):
        c.setFont(face,size)
        c.drawString(inset,h-y,text)
    label("Alex Seam",40,"Helvetica-Bold",24)
    label("Experience",70,"Helvetica-Bold",13)
    label("Completed the sample workflow.",89)
    c.showPage()
    label("Education",37,"Helvetica-Bold",13)
    label("Research Fellow",58,"Helvetica-Bold",11)
    c.setFont("Helvetica-Oblique",10)
    c.drawRightString(w-inset,h-58,"2022–2024")
    c.setFillColorRGB(.612,.141,.227)
    label("Research archive",78)
    c.linkURL(target,(inset,h-80,inset+c.stringWidth("Research archive","Helvetica",10),h-69),relative=0)
    c.save()
    raise SystemExit(0)

draft = json.loads((root/"fixture.json").read_text())
preview = json.loads((root/"preview.json").read_text())
assert preview["revision"] == draft["revision"] and preview["design"] == draft["design"], "Preview changed revision or design"
assert len(preview["pages"]) == 2
assert [p["page"] for p in preview["pages"]] == [1,2]
blocks = [{b["id"]:b for b in p["blocks"]} for p in preview["pages"]]
assert "seam-education" not in blocks[0] and {"seam-education","seam-role","seam-link"} <= blocks[1].keys()
date = blocks[1]["seam-role"]["dates"]
assert date["text"] == "2022–2024" and date["italic"]
assert [entry["href"] for entry in blocks[1]["seam-link"]["links"]] == [target]
source, export = [fitz.open(root/(stem+".pdf")) for stem in ("reference","export")]
assert len(source) == len(export) == 2
checks = [["Alex Seam","Experience","Completed the sample workflow."],["Education","Research Fellow","2022–2024","Research archive"]]
def image(page):
    pix = page.get_pixmap(matrix=fitz.Matrix(96/72,96/72), alpha=False)
    return Image.frombytes("RGB",(pix.width,pix.height),pix.samples)
report=[]
for i,(src,out) in enumerate(zip(source,export)):
    assert abs(out.rect.width-A4[0]) < .1 and abs(out.rect.height-A4[1]) < .1
    for page in (src,out):
        for text in checks[i]:
            assert page.search_for(text), (i+1,text)
    a,b = image(src),image(out)
    p = Image.open(root/f"preview-{i+1}.png").convert("RGB")
    report.append({"page":i+1,"source_to_preview":changed_pixels(a,p),"source_to_export":changed_pixels(a,b),
                   "preview_to_export":changed_pixels(p,b)})
assert not export[0].search_for("Education"), "Orphan Education heading"
page = export[1]
date_box = page.search_for("2022–2024")[0]
role_box = page.search_for("Research Fellow")[0]
assert abs(date_box.y0-role_box.y0) < 3 and date_box.x0 > role_box.x1
assert abs(date_box.x1-(page.rect.width-6*72/25.4)) < 1.5
assert any(s["text"] == "2022–2024" and s["flags"] & 2
           for b in page.get_text("dict")["blocks"] for line in b.get("lines",[]) for s in line["spans"])
assert any(link.get("uri")==target and any(rect.intersects(link["from"]) for rect in page.search_for("Research archive")) for link in page.get_links())
(root/"seam-metrics.json").write_text(json.dumps(report,indent=2))
print(json.dumps(report,indent=2))
assert all(v["strict_changed_pixels_pass"] for p in report for k,v in p.items() if k!="page"), "Strict seam visual comparison failed"
