"""Native selected LaTeX vs selected editor/PDF: raw per-page RGB; no manufactured reference."""
import argparse
import json
import pathlib
import re
import unicodedata
from PIL import Image, ImageChops
import fitz

parser=argparse.ArgumentParser()
parser.add_argument("folder",type=pathlib.Path)
parser.add_argument("--assert-parity",action="store_true",help="Require all actual pages to match paper, content, links and <10% raw changed pixels.")
args=parser.parse_args()
root=args.folder
selected=json.loads((root/"selected.json").read_text())
preview=json.loads((root/"preview.json").read_text())
assert preview["revision"]==selected["revision"]
editor=fitz.open(root/"editor.pdf")
native=fitz.open(root/"main.pdf")
links_expected=[]
text_expected=[]
def visit(nodes):
    for node in nodes:
        text=node["text"]
        rich=node.get("richText")
        if rich:
            text="".join(run["text"] for run in rich)
            links_expected.extend(run["href"] for run in rich if run.get("href"))
        else:
            links_expected.extend(re.findall(r"\[[^\]]+\]\(([^)]+)\)",text))
            text=re.sub(r"\[([^\]]+)\]\([^)]+\)",r"\1",text)
        if text.strip(): text_expected.append(text)
        if node.get("dates"): text_expected.append(node["dates"])
        visit(node.get("children",[]))
visit(selected["draft"]["children"])
def normalized(text):
    text=unicodedata.normalize("NFKC",text)
    return re.sub(r"\s+"," ",text).strip()
def ordered_chars(text):
    return re.sub(r"[\s•]", "", unicodedata.normalize("NFKC", text))
def completeness(text,links):
    ordered=ordered_chars(text)==ordered_chars(" ".join(text_expected))
    text=normalized(text)
    missing=[item for item in text_expected if normalized(item) not in text]
    return {"orderedNormalizedTextExact":ordered,"expectedBlocks":len(text_expected),"missingBlocks":missing,"expectedLinks":sorted(set(links_expected)),"foundLinks":sorted(set(links)),"missingLinks":sorted(set(links_expected)-set(links)),"unexpectedLinks":sorted(set(links)-set(links_expected)),"excludedTextAbsent":"Excluded synthetic draft note." not in text}
def pdf_summary(pdf):
    return {"pages":[{"width":p.rect.width,"height":p.rect.height,"fonts":sorted({span["font"] for block in p.get_text("dict")["blocks"] for row in block.get("lines",[]) for span in row["spans"]}),"first":p.get_text().splitlines()[:3],"last":p.get_text().splitlines()[-3:]} for p in pdf],
        "content":completeness("\n".join(p.get_text() for p in pdf),[item["uri"] for p in pdf for item in p.get_links() if "uri" in item])}
def raster(page,path):
    page.get_pixmap(matrix=fitz.Matrix(96/72,96/72),alpha=False).save(path)
    return Image.open(path).convert("RGB")
def compare(a,b,filename):
    result={"sizeA":a.size,"sizeB":b.size,"changedPercent":None}
    if a.size!=b.size: return result
    diff=ImageChops.difference(a,b)
    mask=ImageChops.lighter(ImageChops.lighter(*diff.split()[:2]),diff.split()[2])
    hist=mask.histogram()
    result["changedPixels"]=sum(hist[1:])
    result["totalPixels"]=a.width*a.height
    result["changedPercent"]=round(result["changedPixels"]/result["totalPixels"]*100,6)
    diff.save(root/filename)
    return result
summary={"revision":preview["revision"],"selectedSections":[n["text"] for n in selected["draft"]["children"] if n["type"]=="section"],
         "editor":pdf_summary(editor),"native":pdf_summary(native),"preview":{"pages":[{"width":p["size"][0],"height":p["size"][1]} for p in preview["pages"]],
          "content":completeness("\n".join(p["text"] for p in preview["pages"]),[href for p in preview["pages"] for href in p["links"]])},"comparisons":[]}
for i in range(max(len(editor),len(native),len(preview["pages"]))):
    row={"page":i+1}
    e=raster(editor[i],root/f"editor-{i+1}.png") if i<len(editor) else None
    n=raster(native[i],root/f"native-{i+1}.png") if i<len(native) else None
    p=Image.open(root/f"preview-{i+1}.png").convert("RGB") if i<len(preview["pages"]) else None
    for label,a,b in [("editorToNative",e,n),("previewToNative",p,n),("previewToEditor",p,e)]:
        row[label]=compare(a,b,f"{label}-{i+1}.png") if a is not None and b is not None else None
    summary["comparisons"].append(row)
failures=[]
if len(editor)!=len(native) or len(editor)!=len(preview["pages"]):
    failures.append(f"Page count differs: editor={len(editor)}, native={len(native)}, preview={len(preview['pages'])}")
for i in range(min(len(editor),len(native),len(preview["pages"]))):
    sizes=[summary[group]["pages"][i] for group in ("editor","native","preview")]
    if any(max(s[edge] for s in sizes)-min(s[edge] for s in sizes)>0.1 for edge in ("width","height")):
        failures.append(f"Paper dimensions differ: page {i+1}")
for group in ("editor","native","preview"):
    content=summary[group]["content"]
    if not content["orderedNormalizedTextExact"] or content["missingBlocks"] or content["missingLinks"] or content["unexpectedLinks"] or not content["excludedTextAbsent"]:
        failures.append(f"Content differs: {group}")
for comparison in summary["comparisons"]:
    for label in ("editorToNative","previewToNative","previewToEditor"):
        result=comparison[label]
        if not result or result["changedPercent"] is None or result["changedPercent"]>=10:
            failures.append(f"Raw RGB parity fails: {label}, page {comparison['page']}")
summary["strictPass"]=not failures
summary["strictFailures"]=failures
(root/"comparison.json").write_text(json.dumps(summary,indent=2,ensure_ascii=False))
print(json.dumps(summary,indent=2,ensure_ascii=False))
if args.assert_parity:
    assert not failures,"; ".join(failures)
