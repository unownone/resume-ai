"""Three-way PDF/canvas comparisons for locally prepared public samples."""
import argparse, collections, difflib, json, pathlib, re, statistics, unicodedata
import fitz
from fidelity_link_findings import link_findings
from fidelity_gate import compare_documents
from PIL import Image, ImageChops, ImageFilter, ImageOps, ImageStat

ap = argparse.ArgumentParser()
ap.add_argument("corpus", type=pathlib.Path)
ap.add_argument("--sample", action="append", default=[])
ap.add_argument("--require-render-parity", action="store_true")
ap.add_argument("--strict-pixels", action="store_true")
args = ap.parse_args()
thresholds = dict(paper_pt=.15, left_anchor_pt=2, top_anchor_pt=3, text_retention=.995, order_ratio=.985, ink_overlap_2px=.90)

def words(text):
    normalized = unicodedata.normalize("NFKC", text).casefold()
    return re.findall(r"[^\W_]+(?:['’][^\W_]+)?", normalized, re.UNICODE)

def compare_text(a, b, maximum=14):
    a,b = words(a),words(b)
    ma,mb = collections.Counter(a),collections.Counter(b)
    sm = difflib.SequenceMatcher(None, a, b, autojunk=False)
    differences = []
    for tag, i, j, k, l in sm.get_opcodes():
        if tag!="equal" and len(differences)<maximum:
            differences.append(dict(change=tag, left_word=i, right_word=k, left=a[i:min(j,i+8)], right=b[k:min(l,k+8)]))
    return dict(left_words=len(a),right_words=len(b),retention=round(sum((ma&mb).values())/max(1,len(a)),5),
                order_ratio=round(sm.ratio(),5), differences=differences)

def bitmap(page,path):
    pix=page.get_pixmap(matrix=fitz.Matrix(96/72,96/72),alpha=False)
    pix.save(path)
    return Image.open(path).convert("RGB")

def image_pair(a,b,normalize=False):
    if normalize and a.size!=b.size: b=b.resize(a.size,Image.Resampling.LANCZOS)
    sz=(min(a.width,b.width),min(a.height,b.height))
    a,b=[im.crop((0,0,*sz)) for im in (a,b)]
    diff=ImageChops.difference(a,b)
    raw=round(sum(ImageStat.Stat(diff).mean)/3,4)
    a,b=[ImageOps.grayscale(im).point(lambda x: 255 if x<220 else 0) for im in (a,b)]
    overlap=min(ImageStat.Stat(ImageChops.multiply(x,y.filter(ImageFilter.MaxFilter(5)))).sum[0]/
                max(1,ImageStat.Stat(x).sum[0]) for x,y in ((a,b),(b,a)))
    return dict(mean_absolute_rgb=raw, ink_overlap_2px=round(overlap,4), scale_normalized=normalize)

def text_spans(pdf):
    for i,page in enumerate(pdf,1):
        for b in page.get_text("dict")["blocks"]:
            for line in b.get("lines", []):
                for s in line["spans"]: yield i,s

def find_export_line(pdf, text):
    query=" ".join(text.split())
    if not query or len(query)>200: return []
    res=[]
    for pageno, page in enumerate(pdf,1):
        for item in page.search_for(query):
            res.append((pageno,list(item)))
    return res

def audit(folder):
    meta=json.loads((folder/"source.json").read_text())
    captured=json.loads((folder/"preview.json").read_text())
    fixture=json.loads((folder/"fixture.json").read_text())
    assert captured["revision"]==fixture["revision"] and captured["design"]==fixture["design"]
    source=fitz.open(folder/"source.pdf")
    rendered=fitz.open(folder/"export.pdf")
    initial="\n".join(r["text"] for r in meta["rows"])
    preview="\n".join(b["text"] for p in captured["pages"] for b in p["blocks"])
    pdf="\n".join(p.get_text() for p in rendered)
    source_to_preview=compare_text(initial,preview)
    source_to_export=compare_text(initial,pdf)
    preview_to_export=compare_text(preview,pdf)
    sizes={ "source":[list(p.rect)[2:] for p in source],
        "preview":[p["size"] for p in captured["pages"]],
        "export":[list(p.rect)[2:] for p in rendered] }
    ref_targets=sorted({l["uri"] for l in meta["links"]})
    preview_targets=sorted({l["href"] for p in captured["pages"] for b in p["blocks"] for l in b["links"] if l["href"]})
    export_links=[dict(page=i,target=l["uri"],rect=list(l["from"])) for i,p in enumerate(rendered,1)
                  for l in p.get_links() if "uri" in l]
    export_targets=sorted({l["target"] for l in export_links})
    findings=link_findings(captured["pages"],export_links)
    image_metrics=[]
    for i in range(max(len(source),len(rendered),len(captured["pages"]))):
        im={}
        if i<len(source): im["source"]=bitmap(source[i],folder/f"source-{i+1}.png")
        if i<len(rendered): im["export"]=bitmap(rendered[i],folder/f"export-{i+1}.png")
        if i<len(captured["pages"]): im["preview"]=Image.open(folder/f"preview-{i+1}.png").convert("RGB")
        pairs={}
        for a,b in [("source","preview"),("source","export"),("preview","export")]:
            if a in im and b in im:pairs[a+"_to_"+b]=image_pair(im[a],im[b],normalize=(a=="source"))
        image_metrics.append(dict(page=i+1,**pairs))
    # Strict comparisons use raw page rasters, unlike the older normalized
    # diagnostic metrics. Source captions intentionally stay in the raw source.
    def artifact_pages(pdf, prefix):
        return [dict(raster=folder/f"{prefix}-{i}.png", text=p.get_text(),
                     size=[p.rect.width,p.rect.height], images=len(p.get_image_info()),
                     links=[l["uri"] for l in p.get_links() if "uri" in l]) for i,p in enumerate(pdf,1)]
    strict_source=artifact_pages(source,"source")
    strict_export=artifact_pages(rendered,"export")
    strict_preview=[dict(raster=folder/f'preview-{p["page"]}.png',
                     text=p.get("renderedText", "\n".join(b["text"] for b in p["blocks"])), size=p["size"], images=p.get("images"),
                     links=[l["href"] for b in p["blocks"] for l in b["links"] if l["href"]]) for p in captured["pages"]]
    strict_gate=dict(source_to_preview=compare_documents(strict_source,strict_preview,folder/"strict-diffs","source-to-preview"),
                     source_to_export=compare_documents(strict_source,strict_export,folder/"strict-diffs","source-to-export"),
                     preview_to_export=compare_documents(strict_preview,strict_export,folder/"strict-diffs","preview-to-export"))
    strict_gate["passed"]=all(strict_gate[k]["passed"] for k in ("source_to_preview","source_to_export","preview_to_export"))
    preview_blocks={}
    for page in captured["pages"]:
        for b in page["blocks"]:
            preview_blocks.setdefault(b["id"],[]).append((page["page"],b))
    source_offsets, export_offsets, date_offsets, shifted, unresolved=[],[],[],[],[]
    # Anchors keyed to the import row ids. Unique text only for unambiguous PDF matches.
    for i,row in enumerate(meta["rows"]):
        key=f"row-{i}"
        if key not in preview_blocks: continue
        page,b=preview_blocks[key][0]
        sy=meta["geometry"][row["page"]-1]["visible"][1]
        sx=meta["geometry"][row["page"]-1]["visible"][0]
        dw,dh=captured["pages"][page-1]["size"]
        if page==row["page"]:
            source_offsets.append([abs(b["ink"][0]-row["rect"][0]*dw/sx),abs(b["ink"][1]-row["rect"][1]*dh/sy)])
        if page!=row["page"] and len(shifted)<24: shifted.append(dict(id=key,source=row["page"],preview=page))
        if b["dates"]:
            ds=find_export_line(rendered,b["dates"]["text"])
            if len(ds)==1 and ds[0][0]==page: date_offsets.append(abs(b["dates"]["ink"][2]-ds[0][1][2]))
        if b["dates"] or "\n" in b["text"] or len(preview_blocks[key])!=1: continue
        matches=find_export_line(rendered,b["text"])
        if len(matches)==1:
            pp,rect=matches[0]
            if pp==page:
                export_offsets.append([abs(b["ink"][0]-rect[0]),abs(b["ink"][1]-rect[1])])
            elif len(shifted)<24:shifted.append(dict(id=key,preview=page,export=pp))
        elif not matches and len(unresolved)<24: unresolved.append(key)
    def offsets(a):
        if not a:return {"anchors":0}
        x,y=zip(*a)
        return dict(anchors=len(a),median_left=round(statistics.median(x),3),median_top=round(statistics.median(y),3),
                    max_left=round(max(x),3),max_top=round(max(y),3))
    counts={"source":len(source),"preview":len(captured["pages"]),"export":len(rendered)}
    import_gaps=[]
    render_gaps=[]
    if counts["source"]!=counts["preview"]:import_gaps.append("Page count changed during import/layout.")
    if source_to_preview["retention"]<thresholds["text_retention"]:import_gaps.append("Source text retention is below the gate.")
    if source_to_preview["order_ratio"]<thresholds["order_ratio"]:import_gaps.append("Source word order is below the gate; inspect reading-order diffs.")
    if set(ref_targets)-set(preview_targets):import_gaps.append("Source link targets did not all survive to preview.")
    if meta["diagnostics"]:import_gaps.append("The extractor flagged uncertain dates or link spans; review source geometry.")
    if counts["preview"]!=counts["export"]:render_gaps.append("Preview and export page counts differ.")
    if any(abs(x-y)>thresholds["paper_pt"] for a,b in zip(sizes["preview"],sizes["export"]) for x,y in zip(a,b)):
        render_gaps.append("Preview and export page sizes differ.")
    if preview_to_export["retention"]<thresholds["text_retention"]:render_gaps.append("Export text retention is below the gate.")
    if preview_to_export["order_ratio"]<thresholds["order_ratio"]:render_gaps.append("Export reading order is below the gate.")
    if set(preview_targets)!=set(export_targets):render_gaps.append("Preview and export link targets differ.")
    if any(f["severity"]=="error" for f in findings):
        render_gaps.append("One or more hyperlink occurrences lost their clickable area; see findings.")
    if any(p.get("preview_to_export",{}).get("ink_overlap_2px",1)<thresholds["ink_overlap_2px"] for p in image_metrics):
        render_gaps.append("Preview/export raster ink overlap is below the gate.")
    if export_offsets and (max(x for x,y in export_offsets)>thresholds["left_anchor_pt"]
                           or max(y for x,y in export_offsets)>thresholds["top_anchor_pt"]):
        render_gaps.append("One or more aligned text anchors exceed position tolerances.")
    result=dict(schemaVersion=2,findings=findings,sample=meta["sample"], hashes={"collection":meta["collection_sha256"],"isolated":meta["isolated_sha256"]},
      revision=captured["revision"],thresholds=thresholds,counts=counts,sizes=sizes,
      fonts=dict(source=meta["fonts"],export=collections.Counter(s["font"] for _,s in text_spans(rendered))),
      export_style_inventory=collections.Counter(f"{s['font']} / {s['size']:.2f}pt / #{s['color']:06x} / {'italic' if s['flags']&2 else 'upright'}" for _,s in text_spans(rendered)),
      links=dict(source=ref_targets,preview=preview_targets,export=export_targets),
      dates=dict(typed_in_preview=sum(bool(b["dates"]) for page in captured["pages"] for b in page["blocks"]),
                 matched_pdf_dates=len(date_offsets),max_right_difference_pt=max(date_offsets,default=None)),
      geometry=dict(source_to_preview=offsets(source_offsets),preview_to_export=offsets(export_offsets)),
      page_shifts=shifted, ambiguous_or_unmatched_export_anchors=unresolved,
      comparisons=dict(source_to_preview=source_to_preview,source_to_export=source_to_export,preview_to_export=preview_to_export),
      raster=image_metrics, strict_gate=strict_gate, import_diagnostics=meta["diagnostics"],import_gaps=import_gaps,render_gaps=render_gaps)
    (folder/"corpus-diff.json").write_text(json.dumps(result,ensure_ascii=False,indent=2))
    return {k:result[k] for k in ("schemaVersion","findings","sample","hashes","revision","counts","sizes","fonts","links","dates","geometry","raster","strict_gate","import_gaps","render_gaps")} | {
        "comparisons":{k:{i:v[i] for i in ("retention","order_ratio")} for k,v in result["comparisons"].items()}
    }

results=[]
for folder in sorted(args.corpus.iterdir()):
    if not folder.is_dir() or args.sample and folder.name not in args.sample:continue
    try:
        result=audit(folder)
        results.append(result)
        print(folder.name, result["counts"], result["comparisons"], "import gaps",len(result["import_gaps"]),"render gaps",len(result["render_gaps"]))
    except Exception as exc:
        results.append({"id":folder.name,"error":str(exc)})
        print(folder.name, "FAILED TO AUDIT:",exc)
(args.corpus/"summary.json").write_text(json.dumps(results,ensure_ascii=False,indent=2))
if not results or any("error" in row or args.require_render_parity and row["render_gaps"] or args.strict_pixels and not row["strict_gate"]["passed"] for row in results):
    raise SystemExit(1)
