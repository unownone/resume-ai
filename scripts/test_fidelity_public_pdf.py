"""Exercise the actual public PDF validation entrypoint without a browser.

A tiny fictional PDF provides real independently extracted glyph lines. Only
the expensive raster subprocess is substituted with pinned synthetic rasters;
the validator still opens the PDF, verifies evidence hashes, compares actual
structure/styles and enforces the unchanged exclusive per-page pixel gate.
This is a wiring regression, not release evidence for any public template.
"""
from contextlib import redirect_stdout
import hashlib
import io
import json
from pathlib import Path
import runpy
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

import fitz
from PIL import Image


SCRIPT = Path(__file__).with_name("validate-public-template.py")


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


class PublicPDFLiteralWrapTest(unittest.TestCase):
    def validate_fixture(self, mutation=None):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            # Authored synthetic DOM witness; the actual PDF extractor must
            # independently observe matching glyphs and the same line wrap.
            witness = dict(token="month-end", left="month-", right="end",
                           hyphenRect=[137.65, 23.17, 141.31, 38.29],
                           rightRect=[10, 37.17, 16.12, 52.29])
            if mutation == "forged-witness":
                witness["rightRect"] = [v + 8 for v in witness["rightRect"]]

            pdf = root / "export.pdf"
            with fitz.open() as doc:
                page = doc.new_page(width=200, height=100)
                page.insert_font(fontname="FixtureFont", fontbuffer=fitz.Font("helv").buffer)
                if mutation == "missing-independent-witness":
                    # The split pair is present but on the same rendered line.
                    page.insert_text((10, 35), "Reduced month- end review delays.",
                                     fontname="FixtureFont", fontsize=11)
                else:
                    left = "Reduced month" if mutation == "missing-hyphen" else "Reduced month-"
                    right = "end review changed." if mutation == "changed-text" else "end review delays."
                    page.insert_text((60, 35), left, fontname="FixtureFont", fontsize=11)
                    page.insert_text((10, 49), right, fontname="FixtureFont", fontsize=11)
                    if mutation == "duplicate-split":
                        page.insert_text((10, 70), "month- end", fontname="FixtureFont", fontsize=11)
                doc.save(pdf)

            # The fixture DOM uses the actual embedded font family; the
            # validator still verifies embedding and observed per-glyph styles.
            with fitz.open(pdf) as doc:
                face = doc[0].get_text("dict")["blocks"][0]["lines"][0]["spans"][0]["font"]
            text = "Reduced month-end review delays."
            style = dict(text=text, family=face, fontVerified=True, color="#000000",
                         sizePt=11, bold=False, italic=False)
            preview = root / "preview.json"
            preview.write_text(json.dumps(dict(revision=1, pages=[dict(
                page=1, size=[200, 100], renderedText=text, blocks=[], images=0,
                styleRuns=[style], literalHyphenWraps=[witness])])))
            fixture = root / "fixture.json"
            fixture.write_text(json.dumps(dict(revision=1)))
            Image.new("RGB", (100, 10), "white").save(root / "preview-1.png")
            capture = dict(revision=1, pages=1, browser="fixture",
                           browserExecutableSha256="a" * 64,
                           previewSha256=digest(preview), fixtureSha256=digest(fixture),
                           previewRasterSha256=[digest(root / "preview-1.png")],
                           downloads=[dict(format="pdf", file=pdf.name, sha256=digest(pdf), revision=1)])
            (root / "browser-evidence.json").write_text(json.dumps(capture))

            def fake_raster(args, *, cwd, **kwargs):
                self.assertEqual(args[0], "node")
                self.assertEqual(Path(args[1]).name, "capture-consistent-raster.mjs")
                dest = cwd / "consistent-raster"
                dest.mkdir()
                path = dest / "reference-1.png"
                im = Image.new("RGB", (100, 10), "white")
                if mutation == "raster-boundary":
                    # One channel by one at exactly 10% remains red.
                    for x in range(100):
                        im.putpixel((x, 0), (254, 255, 255))
                im.save(path)
                (dest / "evidence.json").write_text(json.dumps(dict(documents=dict(
                    reference=dict(pages=[dict(raster=dict(path=str(path.relative_to(cwd)), sha256=digest(path)))])))))
                return subprocess.CompletedProcess(args, 0)

            # Run the real script and then consume its published validation
            # result, so a missing PDF-only opt-in in production fails here.
            with patch.object(sys, "argv", [str(SCRIPT), str(root)]), \
                    patch("subprocess.run", side_effect=fake_raster) as raster, \
                    redirect_stdout(io.StringIO()):
                runpy.run_path(str(SCRIPT), run_name="__main__")
            raster.assert_called_once()
            result = json.loads((root / "validation.json").read_text())["pdf"]
            self.assertNotIn("error", result, result)
            return result

    def test_real_pdf_entrypoint_accepts_only_witnessed_wrap(self):
        result = self.validate_fixture()
        self.assertTrue(result["passed"], result)
        page = result["live"]["pages"][0]
        self.assertEqual(page["structure"]["verified_literal_hyphen_wraps"][0]["token"], "month-end")
        self.assertTrue(page["style"]["passed"])
        self.assertEqual(page["raster"]["changed_percent"], 0)

    def test_real_pdf_entrypoint_keeps_structural_negatives_red(self):
        for mutation in ("missing-independent-witness", "forged-witness", "missing-hyphen",
                         "changed-text", "duplicate-split"):
            with self.subTest(mutation=mutation):
                result = self.validate_fixture(mutation)
                self.assertFalse(result["passed"], result)
                page = result["live"]["pages"][0]
                self.assertTrue(page["raster"]["passed"])
                self.assertFalse(page["structure"]["passed"])
                self.assertIn("selectable_text_or_reading_order_differs", page["structure"]["failures"])
                self.assertEqual(page["structure"]["verified_literal_hyphen_wraps"], [])

    def test_real_pdf_entrypoint_keeps_raster_boundary_red(self):
        result = self.validate_fixture("raster-boundary")
        self.assertFalse(result["passed"], result)
        page = result["live"]["pages"][0]
        self.assertTrue(page["structure"]["passed"])
        self.assertTrue(page["style"]["passed"])
        self.assertEqual(page["raster"]["changed_percent"], 10)
        self.assertFalse(page["raster"]["passed"])
        self.assertEqual(page["raster"]["color_tolerance_max_channel"], 0)


if __name__ == "__main__":
    unittest.main()
