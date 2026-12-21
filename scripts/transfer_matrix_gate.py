"""Aggregate strict synthetic transfer lanes. Missing evidence is never a pass."""
import argparse,json,pathlib,re
PAIRS=("source_to_preview","source_to_export","preview_to_export")
SHA=re.compile(r"^[a-f0-9]{64}$")
def digest(v):
    return isinstance(v,str) and bool(SHA.fullmatch(v))
def positive(v):
    return type(v) is int and v>0
def links(v):
    return isinstance(v,list) and all(isinstance(x,dict) and set(x)=={"page","label","target"} and positive(x["page"])
       and all(isinstance(x[k],str) and x[k] for k in ("label","target")) for x in v)
def evaluate(manifest,records):
    cases=manifest["cases"]
    if manifest.get("version")!=1 or manifest.get("strictThresholdPercent")!=10 or not cases or len({c["id"] for c in cases})!=len(cases):
        raise ValueError("Invalid fixed strict manifest")
    known={c["id"] for c in cases}
    if not isinstance(records,dict) or records.keys()-known:
        raise ValueError("Unexpected case IDs")
    result={}
    for case in cases:
        key=case["id"]
        record=records.get(key)
        errors=[]
        if not case.get("reference"): errors.append("independent reference not wired")
        if not isinstance(record,dict):
            result[key]=errors+["required case evidence missing"]
            continue
        for k in ("source","preview","export"):
            artifact=record.get(k)
            if not isinstance(artifact,dict) or artifact.get("status")!="ok" or not digest(artifact.get("artifactSha256")) or not isinstance(artifact.get("rendererVersion"),str) or not artifact.get("rendererVersion"):
                errors.append(f"{k} renderer failed or artifact/version absent")
        if errors:
            result[key]=errors
            continue
        src,pre,exp=(record[k] for k in ("source","preview","export"))
        if not positive(pre.get("revision")) or pre.get("revision")!=exp.get("revision"):
            errors.append("preview/export revision mismatch")
        if not digest(pre.get("selectionSha256")) or pre.get("selectionSha256")!=exp.get("selectionSha256") or pre.get("selectionSha256")!=src.get("selectionSha256"):
            errors.append("independent source and produced selection mismatch")
        if not digest(src.get("orderedTextSha256")) or src.get("orderedTextSha256")!=pre.get("orderedTextSha256") or src.get("orderedTextSha256")!=exp.get("orderedTextSha256"):
            errors.append("ordered text mismatch")
        if not links(src.get("links")) or src.get("links")!=pre.get("links") or src.get("links")!=exp.get("links"):
            errors.append("ordered page/link labels or targets mismatch")
        pages=src.get("pages")
        if not isinstance(pages,list) or not pages or pages!=pre.get("pages") or pages!=exp.get("pages") or any(
            not isinstance(size,list) or len(size)!=2 or not all(positive(n) for n in size) for size in pages):
            errors.append("page dimensions/count mismatch")
        else:
            rasters=record.get("raster",{})
            for pair in PAIRS:
                rows=rasters.get(pair) if isinstance(rasters,dict) else None
                if not isinstance(rows,list) or len(rows)!=len(pages):
                    errors.append(f"{pair}: missing per-page raster")
                    continue
                for i,(size,row) in enumerate(zip(pages,rows),1):
                    total=size[0]*size[1]
                    count=row.get("changed") if isinstance(row,dict) else None
                    if not isinstance(row,dict) or row.get("page")!=i or row.get("total")!=total or type(count)is not int or count<0 or count>total:
                        errors.append(f"{pair} page {i}: invalid exact pixel evidence")
                    elif count*10>=total:
                        errors.append(f"{pair} page {i}: {count}/{total} changed pixels")
        result[key]=errors
    return result
if __name__=="__main__":
    p=argparse.ArgumentParser()
    p.add_argument("manifest",type=pathlib.Path)
    p.add_argument("records",type=pathlib.Path)
    ns=p.parse_args()
    output=evaluate(json.loads(ns.manifest.read_text()),json.loads(ns.records.read_text()))
    print(json.dumps(output,indent=2))
    raise SystemExit(any(output.values()))
