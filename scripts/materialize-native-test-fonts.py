"""Materialize only verified local pinned WOFFs for isolated native test engines."""
import hashlib,json,sys
from pathlib import Path
from fontTools.ttLib import TTFont
repo=Path(__file__).resolve().parent.parent
out=Path(sys.argv[1]).resolve()
if out.is_relative_to(repo):raise SystemExit('Font test cache must be outside the checkout')
out.mkdir(parents=True,exist_ok=True)
pinned=json.loads((repo/'packages/fonts/pinned.json').read_text())
portable=json.loads((repo/'packages/fonts/portable-bundled.json').read_text())
for spec in portable.values():
    license=repo/'public'/spec['license']['asset'].lstrip('/')
    if hashlib.sha256(license.read_bytes()).hexdigest()!=spec['license']['sha256']:raise SystemExit('Unverified font license')
faces=[f for family in pinned.values() for f in family]+[f for spec in portable.values() for f in spec['faces']]
for face in faces:
    p=(repo/'public'/face['asset'].lstrip('/')).resolve()
    if not p.is_relative_to(repo/'public') or hashlib.sha256(p.read_bytes()).hexdigest()!=face['sha256']:raise SystemExit('Unverified local font asset')
    with TTFont(p) as font:
        font.flavor=None
        font.save(out/(p.stem+'.ttf'))
print('Materialized',len(faces),'verified local font faces')
