"""Edit only one existing Word text run and check native LibreOffice reflow."""
import re
import subprocess
import sys
import xml.etree.ElementTree as ET
from pathlib import Path
from zipfile import ZipFile

folder = Path(sys.argv[1])
source, edited = folder / "fixture.docx", folder / "edited.docx"
ns = {"w": "http://schemas.openxmlformats.org/wordprocessingml/2006/main"}
with ZipFile(source) as original, ZipFile(edited, "w") as target:
    for entry in original.infolist():
        data = original.read(entry.filename)
        if entry.filename == "word/document.xml":
            doc = ET.fromstring(data)
            first = doc.find("./w:body/w:p/w:r/w:t", ns)
            assert first is not None and first.text == "Alex Synthetic"
            assert doc.find(".//w:hyperlink/w:r/w:rPr/w:b", ns) is not None
            before = b">Alex Synthetic</w:t>"
            assert data.count(before) == 1
            addition = b" Fictional text added to exercise normal paragraph wrapping." * 9
            updated = b">Alex Synthetic" + addition + b"</w:t>"
            patched = data.replace(before, updated)
            assert patched.replace(updated, before) == data
            data = patched
        target.writestr(entry, data)
with ZipFile(source) as a, ZipFile(edited) as b:
    assert b.testzip() is None
    for filename in a.namelist():
        if filename != "word/document.xml":
            assert a.read(filename) == b.read(filename), filename

subprocess.run(["libreoffice", f"-env:UserInstallation={((folder / 'lo-edit').resolve().as_uri())}",
                "--headless", "--convert-to", "pdf", "--outdir", str(folder), str(edited)], check=True)


def inspect(pdf):
    xml = subprocess.check_output(["pdftotext", "-bbox-layout", str(pdf), "-"])
    root = ET.fromstring(xml)
    locations = {}
    for index, page in enumerate(root.findall(".//{*}page"), 1):
        for line in page.findall(".//{*}line"):
            words = [(word.text or "") for word in line.findall("./{*}word")]
            label = " ".join(words)
            if "Engineer" in words:
                locations["Engineer"] = (index, float(line.attrib["yMin"]))
            if re.fullmatch(r"2\.[ \t]*Second fictional item", label):
                locations["Second"] = (index, float(line.attrib["yMin"]))
            if label == "Education":
                locations["Education"] = (index, float(line.attrib["yMin"]))
    body = subprocess.check_output(["pdftotext", "-layout", str(pdf), "-"], text=True)
    # Poppler may join an adjacent native list label to its text (e.g. 1.First).
    assert re.search(r"^[ \t]*1\.[ \t]*First fixture link", body, re.M), body
    assert re.search(r"^[ \t]*2\.[ \t]*Second fictional item", body, re.M), body
    assert body.index("Engineer") < body.index("First fixture link") < body.index("Second fictional item") < body.index("Education")
    assert "https://example.org/story" in subprocess.check_output(["pdfinfo", "-url", str(pdf)], text=True)
    return locations


before = inspect(folder / "fixture.pdf")
after = inspect(folder / "edited.pdf")
print(f"LibreOffice anchor coordinates (page, yMin pt): {before} -> {after}", flush=True)
for anchor in ("Engineer", "Second", "Education"):
    assert anchor in before and anchor in after, (anchor, before, after)
for anchor in ("Engineer", "Second"):
    p1, y1 = before[anchor]
    p2, y2 = after[anchor]
    assert p2 > p1 or (p2 == p1 and y2 - y1 > 12), (anchor, before, after)
print(f"LibreOffice reflow with selectable text, numbering and link retained: {before} -> {after}")
