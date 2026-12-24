"""Read exact, bounded native Word half-point evidence from the downloaded DOCX.

No desktop automation or rendering here. Bind the run character order to the
independent native PDF style/text evidence before permitting a size exception.
"""
import re
import zipfile
import xml.etree.ElementTree as ET

from fidelity_styles import characters, stream

W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"


def native_word_size_pages(docx, pages):
    with zipfile.ZipFile(docx) as z:
        members = [i for i in z.infolist() if i.filename == "word/document.xml"]
        if len(members) != 1 or members[0].file_size > 2_000_000:
            raise ValueError("Ambiguous or oversized Word size evidence")
        raw = z.read(members[0])
    if b"<!DOCTYPE" in raw.upper() or b"<!ENTITY" in raw.upper():
        raise ValueError("Word size evidence cannot contain a DTD")
    root = ET.fromstring(raw)
    if root.tag != W + "document":
        raise ValueError("Unexpected Word document root")
    observed = []
    for run in root.iter(W + "r"):
        value = stream("".join(t.text or "" for t in run.findall(W + "t")))
        if not value:
            continue
        sizes = run.findall(W + "rPr/" + W + "sz")
        if len(sizes) != 1:
            raise ValueError("Word run must have one explicit half-point size")
        raw_size = sizes[0].get(W + "val", "")
        if not re.fullmatch(r"[1-9][0-9]{0,2}", raw_size):
            raise ValueError("Invalid Word run half-point size")
        observed.extend((c, int(raw_size)) for c in value)
        if len(observed) > 200_000:
            raise ValueError("Too many Word glyphs")
    cursor = 0
    result = []
    for page in pages:
        actual = characters(page["styleRuns"])
        text = "".join(v[0] for v in actual)
        if text != stream(page["text"]):
            raise ValueError("Native styled text does not cover rendered page")
        proof = observed[cursor:cursor + len(text)]
        if text != "".join(v[0] for v in proof):
            raise ValueError("Native Word run order differs from rendered text")
        result.append(proof)
        cursor += len(text)
    if cursor != len(observed):
        raise ValueError("Unmatched native Word run characters")
    return result
