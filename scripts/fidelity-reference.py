"""Build an independently positioned reference PDF from the fictional fixture only."""
import json, os, pathlib, sys
from fontTools.ttLib import TTFont as OpenFont
from reportlab.lib.colors import HexColor, black
from reportlab.lib.pagesizes import A4
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas

root = pathlib.Path(__file__).resolve().parent.parent
out = pathlib.Path(sys.argv[1]).resolve()
data = json.loads((out / "fixture.json").read_text())
for style, weight in (("normal", 400), ("italic", 400), ("normal", 700)):
    source = root / f"node_modules/@fontsource/inter/files/inter-latin-{weight}-{style}.woff"
    ttf = out / f"Inter-{weight}-{style}.ttf"
    font = OpenFont(source)
    font.flavor = None
    font.save(ttf)
    pdfmetrics.registerFont(TTFont(f"Inter-{weight}-{style}", str(ttf)))
margin_mm = float(os.environ.get("REFERENCE_MARGIN_MM", "6"))
left = margin_mm * 72 / 25.4
width, height = A4
accent = HexColor(data["design"]["color"])
c = canvas.Canvas(str(out / "reference.pdf"), pagesize=A4, invariant=1)
c.setTitle("Synthetic authored reference")
c.setAuthor("Resume AI fidelity fixture")
c.setSubject(f"Sanitized test only; Inter, A4, {margin_mm:g} mm authored inset")
y = left
def text(s, size=10, style="400-normal", color=black, right=False, top=None):
    font = "Inter-" + style
    c.setFillColor(color)
    c.setFont(font, size)
    at = height - (y if top is None else top)
    if right: c.drawRightString(width-left, at, s)
    else: c.drawString(left, at, s)
    return pdfmetrics.stringWidth(s, font, size)
def body(s):
    global y
    y += 16.96
    text(s)
def heading(s):
    global y
    y += 25.37
    text(s, 12.9, "700-normal")
def role(name, dates):
    global y
    y += 21.15
    text(name, 10.8, "700-normal")
    text(dates, 9.612, "400-italic", right=True)
y += 25.4
text("Alex Fidelity", 24.5, "700-normal")
y += 14
length = text("Portfolio", 9.5, color=accent)
c.setStrokeColor(accent)
c.setLineWidth(.45)
c.line(left, height-y-1.2, left+length, height-y-1.2)
c.linkURL("https://example.com/portfolio", (left, height-y-2, left+length, height-y+10), relative=0, thickness=0)
y += 18
heading("Experience")
body("Bramble Systems")
role("Platform Engineer", "2021–2024")
body("•  Built reliable reporting tools.")
role("Backend Engineer", "2018–2021")
all_notes = [item["text"] for item in data["children"] if item["id"].startswith("fidelity-note-")]
first_count = 0
for line in all_notes:
    if y + 16.96 > height - left - 6:
        break
    body(line)
    first_count += 1
c.showPage()
y = left - 3
for line in all_notes[first_count:]:
    body(line)
heading("Education")
education = data["children"][-1]["children"]
body(education[0]["text"])
line = ""
for word in education[1]["text"].split():
    prospective = word if not line else line + " " + word
    if pdfmetrics.stringWidth(prospective, "Inter-400-normal", 10) > width - 2 * left:
        body(line)
        line = word
    else:
        line = prospective
if line: body(line)
c.save()
