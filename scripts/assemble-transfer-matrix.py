"""Combine independently captured case manifests beneath a common evidence directory."""
import argparse
import hashlib
import json
from pathlib import Path
import sys
from fidelity_gate import DPI, RGB_TOLERANCE


def rebase(root, current, value):
    if isinstance(value, list):
        return [rebase(root, current, v) for v in value]
    if not isinstance(value, dict):
        return value
    if set(value) == {"path", "sha256"}:
        p=(current/value["path"]).resolve()
        if not p.is_relative_to(current) or not p.is_file() or hashlib.sha256(p.read_bytes()).hexdigest()!=value["sha256"]:
            raise ValueError("Missing or inconsistent source evidence: "+str(p))
        return {"path":str(p.relative_to(root)),"sha256":value["sha256"]}
    return {k:rebase(root,current,v) for k,v in value.items()}


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("output",type=Path)
    p.add_argument("manifests",type=Path,nargs="+")
    a=p.parse_args()
    root=a.output.resolve().parent
    result=dict(schemaVersion=1,dpi=DPI,rgb_tolerance=RGB_TOLERANCE,cases=[],rejections=[],blocked_cases=[])
    if a.output.exists():
        raise ValueError("Use a new manifest path")
    for path in a.manifests:
        path=path.resolve()
        if not path.is_relative_to(root) or path==a.output.resolve():
            raise ValueError("Every case manifest must be beneath the common output directory")
        spec=json.loads(path.read_text())
        if (spec["schemaVersion"],spec["dpi"],spec["rgb_tolerance"])!=(1,DPI,RGB_TOLERANCE):
            raise ValueError("Unexpected manifest configuration")
        result["cases"].extend(rebase(root,path.parent,spec["cases"]))
        result["rejections"].extend(rebase(root,path.parent,spec.get("rejections",[])))
        result["blocked_cases"].extend(rebase(root,path.parent,spec.get("blocked_cases",[])))
    a.output.write_text(json.dumps(result,indent=2,ensure_ascii=False)+"\n")
    return 0


if __name__=="__main__":
    sys.exit(main())
