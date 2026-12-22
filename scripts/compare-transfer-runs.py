"""Report candidate-vs-baseline strict changes only for identical source/ref hashes."""
import argparse
import json
from pathlib import Path


def load(run):
    manifest=json.loads((run/"manifest.json").read_text())
    report=json.loads((run/"report"/"matrix-results.json").read_text())
    cases={c["id"]:c for c in manifest["cases"]+manifest.get("blocked_cases",[])}
    return manifest,cases,report


def metrics(case):
    if case.get("blocked") or case.get("error"):
        return {}
    pairs={"source-to-preview":case.get("source_to_saved_preview",{})}
    pairs.update({"preview-to-"+k:v for k,v in case.get("selected_preview_to_exports",{}).items()})
    pairs.update({"source-to-"+k:v for k,v in case.get("source_to_exports",{}).items()})
    result={}
    for name,pair in pairs.items():
        result[name]=dict(passed=pair["passed"],expected_pages=pair["expected_page_count"],
                          actual_pages=pair["actual_page_count"], pages={})
        for p in pair["pages"]:
            result[name]["pages"][str(p["page"])]=dict(passed=p["passed"],
                changed_percent=p.get("raster",{}).get("changed_percent"),
                structural_failures=p.get("structure",{}).get("failures"),
                reason=p.get("reason") or p.get("raster",{}).get("reason"))
    return result


def diff(before,after):
    old,oldcases,b=load(before)
    new,newcases,a=load(after)
    if (old["dpi"],old["rgb_tolerance"],old["schemaVersion"])!=(new["dpi"],new["rgb_tolerance"],new["schemaVersion"]):
        raise ValueError("Cannot compare different comparator configurations")
    cases={}
    for cid in sorted(oldcases.keys()|newcases.keys()):
        oldspec,newspec=oldcases.get(cid),newcases.get(cid)
        if not oldspec or not newspec:
            cases[cid]={"comparable":False,"reason":"Case absent from one run"}
            continue
        if any(oldspec[key]["sha256"]!=newspec[key]["sha256"] for key in ["source_input","source_reference_pdf"]):
            cases[cid]={"comparable":False,"reason":"Source or independent reference changed"}
            continue
        prior,current=b["cases"][cid],a["cases"][cid]
        item=dict(comparable=True,baseline_passed=prior["passed"],candidate_passed=current["passed"],
                  baseline_blocked=prior.get("blocked",False),candidate_blocked=current.get("blocked",False),
                  baseline_reason=prior.get("reason"),candidate_reason=current.get("reason"),comparisons={})
        bm,am=metrics(prior),metrics(current)
        for name in sorted(bm.keys()|am.keys()):
            bp,ap=bm.get(name),am.get(name)
            pair=dict(baseline=bp,candidate=ap,changed_percentage_points={})
            if bp and ap:
                for page in bp["pages"].keys()&ap["pages"].keys():
                    x,y=bp["pages"][page]["changed_percent"],ap["pages"][page]["changed_percent"]
                    # Denominator/dimensions match independently pinned reference
                    # only for source comparisons. Preview->output also requires
                    # equal physical/raster dimensions across runs; report raw
                    # values instead of misleading pixel delta if unavailable.
                    if name.startswith("source-to-") and x is not None and y is not None:
                        pair["changed_percentage_points"][page]=y-x
            item["comparisons"][name]=pair
        cases[cid]=item
    return dict(baseline_matrix_passed=b["passed"],candidate_matrix_passed=a["passed"],cases=cases)


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("baseline",type=Path)
    p.add_argument("candidate",type=Path)
    a=p.parse_args()
    print(json.dumps(diff(a.baseline,a.candidate),indent=2,ensure_ascii=False))


if __name__=="__main__":
    main()
