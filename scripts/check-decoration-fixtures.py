"""Validate actual PDF bytes and pixels for document decoration fixtures."""
import argparse, json, pathlib
import fitz
from fidelity_link_findings import link_findings
from fidelity_gate import compare_raster, page_structure
from PIL import Image, ImageChops, ImageFilter, ImageOps, ImageStat

p=argparse.ArgumentParser();p.add_argument("root",type=pathlib.Path);p.add_argument("--require-render-parity",action="store_true")
p.add_argument("--strict-pixels",action="store_true");a=p.parse_args()
reports=[]
for d in sorted(a.root.iterdir()):
    if not d.is_dir(): continue
    try:
        config=json.loads((d/"decoration-meta.json").read_text())
        preview=json.loads((d/"preview.json").read_text())
        fixture=json.loads((d/"fixture.json").read_text())
        assert preview["revision"]==fixture["revision"]
        pdf=fitz.open(d/"export.pdf")
        assert len(pdf)==len(preview["pages"])==1, "Expected a one-page visual fixture."
        p0=pdf[0]
        raster=p0.get_pixmap(matrix=fitz.Matrix(96/72,96/72),alpha=False)
        raster.save(d/"raster.png")
        expected=Image.open(d/"preview-1.png").convert("RGB")
        actual=Image.open(d/"raster.png").convert("RGB")
        strict = compare_raster(expected, actual, d/"strict-diff.png")
        strict_structure = page_structure(
            dict(text=preview["pages"][0].get("renderedText", "\n".join(b["text"] for b in preview["pages"][0]["blocks"])), size=preview["pages"][0]["size"],
                 links=[l["href"] for b in preview["pages"][0]["blocks"] for l in b["links"] if l["href"]],
                 images=preview["pages"][0].get("images")),
            dict(text=p0.get_text(), size=[p0.rect.width,p0.rect.height],
                 links=[l["uri"] for l in p0.get_links() if "uri" in l], images=len(p0.get_image_info())))
        w,h=min(expected.width,actual.width),min(expected.height,actual.height)
        expected,actual=[x.crop((0,0,w,h)) for x in (expected,actual)]
        findings=[]
        def require(yes, detail):
            if not yes: findings.append(detail)
        if a.strict_pixels:
            require(strict["passed"], f"Strict pixel gate: {strict}")
            require(strict_structure["passed"], f"Strict structural gate: {strict_structure}")
        def pix(im,x,y):
            return im.getpixel((max(0,min(w-1,round(x))),max(0,min(h-1,round(y)))))
        def close(label,x,y,tolerance=10):
            first,second=pix(expected,x,y),pix(actual,x,y)
            gap=max(abs(a-b) for a,b in zip(first,second))
            require(gap<=tolerance,f"{label}: preview {first}, PDF {second}, max Δ={gap}")
            return dict(label=label,preview=first,pdf=second,max_channel_delta=gap)
        kind=config["kind"]
        samples=[]
        if kind.startswith("banner"):samples.append(close("banner corner",8,8))
        if kind=="panel" or kind.startswith("banner"):samples.append(close("sidebar fill",w-10,h*.63))
        if kind=="paper":samples.append(close("paper tint",8,8))
        if kind=="edge":samples.append(close("accent edge",w*.50,2))
        if kind=="band":
            section=next(v for v in preview["pages"][0]["blocks"] if v["id"]=="visual-skills")
            x0,y0,x1,y1=section["rect"]
            samples.append(close("section band",x1*4/3-9,(y0+y1)*2/3))
        if config["photo"]:
            require(bool(p0.get_images()),"Portrait image not embedded in the PDF")
            right=w-9*96/25.4;top=9*96/25.4
            samples.append(close("portrait crop left",right-67,top+70,18))
            samples.append(close("portrait crop right",right-22,top+70,18))
            samples.append(close("portrait clipped corner",right-86,top+2,14))
        spans=[s for b in p0.get_text("dict")["blocks"] for l in b.get("lines",[]) for s in l["spans"]]
        for label,flag in [("Bold proof",16),("Italic proof",2)]:
            span=next((s for s in spans if label in s["text"]),None)
            require(bool(span and span["flags"]&flag), f"{label}: correct font variant missing")
        target="https://example.com/portfolio"
        urls=[link for link in p0.get_links() if link.get("uri")==target]
        require(len(urls)==2, "Both clickable Portfolio occurrences must survive")
        for annotation in urls:
            require(p0.rect.contains(annotation["from"]), "Link annotation is outside the paper")
        occurrences = link_findings(preview["pages"], [
            dict(page=1, target=target, rect=list(annotation["from"])) for annotation in urls
        ])
        require(not occurrences, f"Portfolio annotation geometry: {occurrences}")
        mark_shapes=[draw["rect"] for draw in p0.get_drawings()]
        for label,kinds in [("Underline proof",["under"]),("Strike proof",["strike"]),("Block decorated",["under","strike"])]:
            hits=p0.search_for(label)
            require(bool(hits),label+": selectable text missing")
            if not hits: continue
            r=hits[0]
            for line in kinds:
                expected_y=r.y1-1 if line=="under" else (r.y0+r.y1)/2
                lo,hi=(expected_y-2.6,expected_y+3) if line=="under" else (expected_y-3,expected_y+2)
                matches=[draw for draw in mark_shapes if draw.height<=2 and lo<=draw.y0<=hi
                         and min(r.x1,draw.x1)-max(r.x0,draw.x0) >= r.width*.65]
                require(bool(matches),label+": missing "+line+" vector mark")
        masks=[ImageOps.grayscale(img).point(lambda v:255 if v<200 else 0) for img in (expected,actual)]
        overlap=min(ImageStat.Stat(ImageChops.multiply(x,y.filter(ImageFilter.MaxFilter(5)))).sum[0]/
                    max(1,ImageStat.Stat(x).sum[0]) for x,y in ((masks[0],masks[1]),(masks[1],masks[0])))
        raw=sum(ImageStat.Stat(ImageChops.difference(expected,actual)).mean)/3
        require(overlap>=.92,f"Only {overlap:.1%} ink overlap within 2px (target ≥92%)")
        reports.append(dict(fixture=d.name,ink_overlap_2px=round(overlap,4),mean_rgb=round(raw,3),samples=samples,findings=findings,strict_pixels=strict,strict_structure=strict_structure))
        print(d.name, "PASS" if not findings else "FAIL", findings)
    except Exception as exc:
        reports.append(dict(fixture=d.name,findings=[str(exc)]))
        print(d.name,"FAILED TO AUDIT:",exc)
(a.root/"decoration-results.json").write_text(json.dumps(reports,indent=2))
if not reports or ((a.require_render_parity or a.strict_pixels) and any(r["findings"] for r in reports)):raise SystemExit(1)
