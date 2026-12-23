# This helper is exclusively for the two authored known-good reference ZIPs.
# It never opens the malicious/missing fixtures and requires exact source bytes
# before writing any paths into a fresh fixture-specific build directory.
from pathlib import Path
from zipfile import ZipFile
import sys
if not __debug__: raise RuntimeError('Fixture checks require Python assertions enabled')
root=Path(sys.argv[1]).resolve()
expected={p.relative_to(root/"project").as_posix():p.read_bytes() for p in (root/"project").rglob("*") if p.is_file()}
with ZipFile(root/"resume.zip") as z:
    assert len(z.namelist())==len(expected)
    assert set(z.namelist())==set(expected)
    for name,value in expected.items():
        assert z.read(name)==value,name
        target=root/"native-zip-input"/name
        target.parent.mkdir(parents=True,exist_ok=True)
        target.write_bytes(value)
