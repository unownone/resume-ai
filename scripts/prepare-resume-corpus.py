"""Isolate public sample PDFs without rescaling, then stage a diagnostic source-to-tree import."""
import argparse, collections, hashlib, json, pathlib, re, statistics
import fitz

parser = argparse.ArgumentParser()
parser.add_argument("input", type=pathlib.Path)
parser.add_argument("output", type=pathlib.Path)
parser.add_argument("--sample", action="append", default=[])
args = parser.parse_args()
repo = pathlib.Path(__file__).resolve().parent.parent
manifest = json.loads((repo / "test/fixtures/public-resume-corpus.json").read_text())
assert not args.output.resolve().is_relative_to(repo), "Public sample copies must stay outside the repository"
year = r"(?:19|20)\d{2}|20XX"
dates = re.compile(rf"(?:(?:[A-Za-z]{{3,9}}\.?\s+)?(?:{year}))\s*(?:[-–—]|to)\s*(?:(?:[A-Za-z]{{3,9}}\.?\s+)?(?:{year})|present|current|now)", re.I)
letters = re.compile(r"[A-Za-z]")
link_scheme = re.compile(r"^(?:https?://|mailto:|tel:)", re.I)

def page_settings(p):
    return { "media":list(p.mediabox), "crop":list(p.cropbox), "trim":list(p.trimbox),
             "bleed":list(p.bleedbox), "art":list(p.artbox), "rotation":p.rotation,
             "visible":[p.rect.width,p.rect.height] }

def digest(path): return hashlib.sha256(path.read_bytes()).hexdigest()

def merge_row_fragments(rows, column_edge):
    # PDFs often store the bullet marker, title and date as independent text
    # objects. Merge only runs sharing an observed baseline within one column.
    # Never merge across a known sidebar divider.
    groups=[]
    for row in sorted(rows, key=lambda r:(r["baseline"],r["rect"][0])):
        col = "main" if column_edge is None or row["rect"][0] >= column_edge else "sidebar"
        target=next((g for g in reversed(groups[-4:]) if g["column"]==col and
                     abs(g["baseline"]-row["baseline"]) <= 1.6),None)
        if target is None:
            groups.append(dict(column=col,baseline=row["baseline"],rows=[row]))
        else:
            target["rows"].append(row)
    combined=[]
    for group in groups:
        merged=sorted(group["rows"],key=lambda r:r["rect"][0])
        spans=[]
        for fragment in merged:
            incoming=fragment["spans"]
            if spans and incoming and not spans[-1]["text"].endswith((" ","\t")) and not incoming[0]["text"].startswith((" ","\t")):
                gap = incoming[0]["rect"][0] - spans[-1]["rect"][2]
                if gap > max(1, incoming[0]["size"]*.12):
                    spans.append(dict(spans[-1], text=" ", href=None))
            spans.extend(incoming)
        b=merged[0]["rect"].copy()
        for item in merged[1:]:
            b=[min(b[0],item["rect"][0]),min(b[1],item["rect"][1]),max(b[2],item["rect"][2]),max(b[3],item["rect"][3])]
        combined.append(dict(page=merged[0]["page"],column=group["column"], baseline=group["baseline"],rect=b,spans=spans,
                             text="".join(x["text"] for x in spans).strip()))
    return combined

def read_source(pdf, omit, column_fraction=None):
    raw, annotations, empty_pages = [], [], []
    for index, page in enumerate(pdf, 1):
        found = []
        urls = [link for link in page.get_links() if isinstance(link.get("uri"), str) and link_scheme.match(link["uri"])]
        annotations.extend({"page":index,"uri":x["uri"],"rect":list(x["from"])} for x in urls)
        for block in page.get_text("dict")["blocks"]:
            for line in block.get("lines", []):
                spans = []
                for span in line["spans"]:
                    text = span["text"].replace("\u00a0"," ")
                    if not text: continue
                    rect = fitz.Rect(span["bbox"])
                    hit = next((x["uri"] for x in urls if (x["from"] & rect).get_area() > rect.get_area() * .4), None)
                    spans.append(dict(text=text, rect=list(rect), size=span["size"], font=span["font"],
                                      bold=bool(span["flags"] & 16), italic=bool(span["flags"] & 2),
                                      color=f"#{span['color']:06x}", href=hit))
                if not spans or not "".join(x["text"] for x in spans).strip(): continue
                text = "".join(x["text"] for x in spans).strip()
                if any(pattern.search(text) for pattern in omit): continue
                found.append(dict(page=index, text=text, rect=list(line["bbox"]),
                                  baseline=line["spans"][0]["origin"][1], spans=spans))
        if not found: empty_pages.append(index)
        # Baseline ordered by geometry; lines on the same baseline sort left to right.
        # Columns with overlapping vertical ranges need a reviewed per-sample policy.
        found = merge_row_fragments(found, page.rect.width * column_fraction if column_fraction is not None else None)
        found.sort(key=lambda row: (row["column"] != "sidebar", round(row["baseline"] / 2), row["rect"][0]))
        raw.extend(found)
    return raw, annotations, empty_pages

def t_for(span, fallback):
    return dict(size=min(60, max(6, round(span["size"], 2))), font=fallback,
                weight=700 if span["bold"] else 400, color=span["color"], italic=span["italic"])

def source_to_tree(rows, body_font):
    tree, group, imported, issues, active_role = [], None, [], [], None
    previous_row = None
    for i, row in enumerate(rows):
        spans = row["spans"]
        text = row["text"]
        first = next((s for s in spans if s["text"].strip()), spans[0])
        base = { "id":f"row-{i}", "type":"paragraph", "text":text, "typography":t_for(first, body_font) }
        base["typography"]["lineHeight"] = 1.12
        previous = previous_row
        previous_row = row
        is_heading = bool(letters.search(text) and len(text) < 57 and
            (text.isupper() or re.fullmatch(r"(?:Professional |Work |Career )?(?:Experience|Education|Skills|Summary|Qualifications|Certifications|Interests)",text,re.I)))
        if i == 0:
            base["type"] = "header"
            tree.append(base)
            active_role = None
        elif is_heading:
            base["type"] = "section"
            base["children"] = []
            tree.append(base)
            group = base
            active_role = None
        else:
            width = row["rect"][2] - row["rect"][0]
            parts = [x for x in spans if x["text"].strip()]
            final = parts[-1] if parts else first
            upcoming = rows[i+1] if i + 1 < len(rows) else None
            # Split only a separately positioned right-edge date with a visible title.
            # This never guesses a calendar value or alters the source document.
            if len(parts) > 1 and dates.fullmatch(final["text"].strip()) and final["rect"][0] - parts[-2]["rect"][2] > 12:
                base["type"], base["dates"] = "role", final["text"].strip()
                base["text"] = "".join(s["text"] for s in spans[:spans.index(final)]).rstrip()
                spans = spans[:spans.index(final)]
                active_role = base
            elif (previous and previous["page"] == row["page"] and
                  abs(previous["baseline"] - row["baseline"]) <= 1.5 and
                  row["rect"][0] - previous["rect"][2] > 10 and
                  dates.fullmatch(text) and imported and imported[-1]["type"] == "paragraph"):
                last = imported[-1]
                last["type"], last["dates"] = "role", text
                active_role = last
                continue
            elif (upcoming and upcoming["page"] == row["page"] and
                  abs(row["baseline"] - upcoming["baseline"]) <= 1.5 and
                  upcoming["rect"][0] - row["rect"][2] > 10 and dates.fullmatch(upcoming["text"])):
                pass # The next row owns the explicitly detached date.
            elif dates.search(text) and len(text) < 145:
                issues.append({"id":base["id"], "reason":"date-range-not-independently-positioned", "page":row["page"]})
            if base["type"] == "paragraph" and text[:1] in ("•","●","§","▪","◦") and active_role is not None:
                base["type"] = "bullet"
                marker = text[0]
                base["text"] = text[1:].lstrip()
                base["listStyle"] = {"marker": {"•":"bullet","●":"bullet","▪":"square","◦":"circle","§":"none"}[marker]}
                if marker == "§": base["text"] = text
            if base["type"] == "bullet":
                if not active_role.get("children"):
                    active_role["children"] = [{"id":base["id"]+"-list","type":"list","text":"","children":[]}]
                active_role["children"][0]["children"].append(base)
            else:
                if base["type"] != "role": active_role = None
                if group is None or len(group["children"]) >= 90:
                    group = {"id":base["id"]+"-group","type":"section","text":"","children":[]}
                    tree.append(group)
                group["children"].append(base)
        runs = []
        for span in spans:
            run = { "text":span["text"], **({"bold":True} if span["bold"] else {}),
                **({"italic":True} if span["italic"] else {}), **({"href":span["href"]} if span["href"] else {}) }
            runs.append(run)
        if "".join(x["text"] for x in runs) == base["text"] and any("href" in x or "bold" in x or "italic" in x for x in runs):
            base["richText"] = runs
        elif any("href" in x for x in runs):
            issues.append({"id":base["id"], "reason":"link-span-did-not-align-after-normalization","page":row["page"]})
        metric = {"header":0,"section":1.45,"role":.92,"bullet":.5}.get(base["type"],.48)
        if metric and previous and previous["page"]==row["page"] and previous["column"]==row["column"]:
            prior_spans=previous["spans"]
            prior_size=next((s["size"] for s in prior_spans if s["text"].strip()),first["size"])
            gap=max(0,row["baseline"]-previous["baseline"]-prior_size*1.12)
            base["style"]={"gap":min(40,round(gap/metric,2))}
        elif metric:
            base["style"]={"gap":0}
        imported.append(base)
    return tree, issues

failed = []
for sample in manifest["samples"]:
    if args.sample and sample["id"] not in args.sample: continue
    src = args.input / sample["file"]
    if not src.exists():
        print(sample["id"] + ": missing input (not skipped as a pass)")
        failed.append(sample["id"])
        continue
    pdf = fitz.open(src)
    start,end = sample["pages"]
    assert 1 <= start <= end <= len(pdf), sample["id"]
    isolate = fitz.open()
    isolate.insert_pdf(pdf, from_page=start-1, to_page=end-1, links=True, annots=True)
    for i in range(len(isolate)):
        assert page_settings(isolate[i]) == page_settings(pdf[start-1+i]), (sample["id"], i, page_settings(isolate[i]))
    dest = args.output / sample["id"]; dest.mkdir(parents=True, exist_ok=True)
    isolate.save(dest / "source.pdf", garbage=4, deflate=True, no_new_id=True)
    src_rows, links, missing = read_source(isolate, [re.compile(x,re.I) for x in sample["omitLines"]], sample.get("sidebarBoundaryFraction"))
    if missing:
        print(sample["id"] + ": no extractable text on isolated pages " + str(missing) + " (OCR required; not passed)")
        failed.append(sample["id"])
        continue
    font_counts = collections.Counter(s["font"] for row in src_rows for s in row["spans"] for _ in s["text"].strip())
    font = "Source Serif 4" if re.search("times|garamond|cambria|serif",font_counts.most_common(1)[0][0],re.I) else "Inter"
    widths = [p.rect.width for p in isolate]
    paper = "A4" if abs(widths[0]-595.28) < 3 else "Letter"
    typical = statistics.median(s["size"] for row in src_rows for s in row["spans"] if s["text"].strip())
    left = statistics.quantiles([row["rect"][0] for row in src_rows], n=10)[0]
    margin = max(6,min(35,round(left * 25.4 / 72, 2)))
    link_colors=collections.Counter(span["color"] for row in src_rows for span in row["spans"]
                                    if span["href"] and span["color"] not in ("#000000","#ffffff"))
    design = dict(font=font,size=max(8,min(20,round(typical,2))),gap=7,margin=margin,
                  color=link_colors.most_common(1)[0][0] if link_colors else "#174e7c",align="left",paper=paper)
    nodes, issues = source_to_tree(src_rows, font)
    source = dict(sample=sample, collection_sha256=digest(src), isolated_sha256=digest(dest/"source.pdf"),
        geometry=[page_settings(p) for p in isolate], fonts=font_counts, links=links, rows=src_rows,
        extraction="PDF baseline and left-to-right geometry; not a semantic/OCR oracle", diagnostics=issues)
    (dest/"source.json").write_text(json.dumps(source,ensure_ascii=False,indent=2))
    (dest/"import.json").write_text(json.dumps(dict(name="Public sample "+sample["id"],design=design,children=nodes),ensure_ascii=False,indent=2))
    print(f'{sample["id"]}: isolated pp. {start}–{end}; {len(src_rows)} text rows, {len(links)} links, {len(issues)} import diagnostics')

if failed:
    raise SystemExit(1)
