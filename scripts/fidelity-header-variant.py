"""Dense header-style contract variant. Never changes baseline artifacts."""
import argparse, json, pathlib, shutil
import fitz

p=argparse.ArgumentParser()
p.add_argument("baseline",type=pathlib.Path)
p.add_argument("variant",type=pathlib.Path)
p.add_argument("--check",action="store_true")
a=p.parse_args()
out=a.variant/"explicit-header"
label="Alex Fidelity"
def anchor(path):
    with fitz.open(path) as pdf:
        for b in pdf[0].get_text("dict")["blocks"]:
            for line in b.get("lines", []):
                for span in line["spans"]:
                    if span["text"] == label:
                        return {k:span[k] for k in ("bbox","font","color","size")}
    raise AssertionError(f"Header missing in {path.name}")
source=anchor(a.baseline/"reference.pdf")

if not a.check:
    out.mkdir(parents=True,exist_ok=True)
    baseline=json.loads((a.baseline/"fixture.json").read_text())
    assert source["font"] == "Inter-Bold" and source["color"] == 0 and source["size"] == 24.5
    header=next(n for n in baseline["children"] if n["id"]=="fidelity-name")
    assert not header.get("typography"), "Blank baseline header contract unexpectedly changed"
    header["typography"]={"font":"Inter","weight":700,"color":"#000000","size":24.5}
    (out/"import.json").write_text(json.dumps(dict(name="Dense explicit header override",
        design=baseline["design"],children=baseline["children"])))
    shutil.copyfile(a.baseline/"reference.pdf",out/"reference.pdf")
    raise SystemExit(0)

assert (a.baseline/"reference.pdf").read_bytes()==(out/"reference.pdf").read_bytes()
after=anchor(out/"export.pdf")
before=anchor(a.baseline/"export.pdf")
saved=json.loads((out/"fixture.json").read_text())
preview=json.loads((out/"preview.json").read_text())
assert saved["revision"] == preview["revision"] and saved["design"] == preview["design"]
header=next(b for b in preview["pages"][0]["blocks"] if b["id"]=="fidelity-name")
assert header["color"] == "rgb(0, 0, 0)" and "Inter" in header["family"]
assert after["font"] == source["font"] and after["color"] == source["color"] and abs(after["size"]-source["size"]) < .01
def deltas(item):
    return dict(x0=round(item["bbox"][0]-source["bbox"][0],3),y0=round(item["bbox"][1]-source["bbox"][1],3),
                right=round(item["bbox"][2]-source["bbox"][2],3))
report=dict(reference=source,baseline=before,variant=after,baselineDeltasPt=deltas(before),variantDeltasPt=deltas(after))
(out/"header-metrics.json").write_text(json.dumps(report,indent=2))
print("Explicit header style variant:",json.dumps(report))
assert abs(report["variantDeltasPt"]["right"]) < abs(report["baselineDeltasPt"]["right"]), "Header right-edge did not improve"
