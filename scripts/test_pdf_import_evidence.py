import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

import pymupdf as pdf

CLI = Path(__file__).with_name("extract-pdf-evidence.py")

class ExtractTests(unittest.TestCase):
    def run_cli(self, file):
        return subprocess.run([sys.executable, CLI, file], capture_output=True, text=True, timeout=25)

    def test_two_columns_and_exact_link(self):
        with tempfile.TemporaryDirectory() as home, pdf.open() as document:
            file = Path(home) / "sample.pdf"
            page = document.new_page(width=595, height=842)
            page.insert_text((40, 60), "EXPERIENCE", fontname="hebo", fontsize=13)
            page.insert_text((40, 90), "Editor demo", fontsize=10)
            page.insert_text((350, 90), "Tools and skills", fontsize=10)
            page.draw_line((40, 70), (250, 70), color=(1, 0, 0))
            page.insert_link({"kind": pdf.LINK_URI, "from": pdf.Rect(40, 80, 68, 93), "uri": "https://example.com/docs"})
            document.save(file)
            result = self.run_cli(file)
            self.assertEqual(result.returncode, 0, result.stderr)
            data = json.loads(result.stdout)
            rows = data["evidence"]["rows"]
            self.assertEqual(rows[0]["kind"], "experience-heading")
            self.assertIs(rows[0]["runs"][0]["bold"], True)
            self.assertEqual(rows[1]["runs"][0]["text"].rstrip(), "Editor")
            self.assertEqual(rows[1]["runs"][0]["link"]["href"], "https://example.com/docs")
            self.assertNotIn("link", rows[1]["runs"][-1])
            self.assertEqual([r["sourceId"] for r in rows], ["pdf-row-1", "pdf-row-2", "pdf-row-3"])
            self.assertEqual(data["pages"][0]["widthPt"], 595)
            self.assertEqual(data["pages"][0]["shapes"][0]["stroke"], [1, 0, 0])
            self.assertIn("multi_column_reading_order_requires_review", {w["code"] for w in data["warnings"]})

    def test_reject_malformed_blank_and_encrypted(self):
        with tempfile.TemporaryDirectory() as home:
            file = Path(home) / "bad.pdf"
            file.write_bytes(b"not a PDF")
            for mode in ("invalid", "blank", "encrypted"):
                if mode != "invalid":
                    with pdf.open() as doc:
                        page = doc.new_page()
                        if mode == "encrypted":
                            page.insert_text((50, 60), "Not available")
                            doc.save(file, encryption=pdf.PDF_ENCRYPT_AES_256, owner_pw="owner", user_pw="user")
                        else:
                            pix = pdf.Pixmap(pdf.csRGB, pdf.IRect(0, 0, 8, 8), False)
                            pix.clear_with(150)
                            page.insert_image(pdf.Rect(20, 20, 50, 50), pixmap=pix)
                            doc.save(file)
                result = self.run_cli(file)
                self.assertNotEqual(result.returncode, 0)
                self.assertFalse(result.stdout)
                self.assertIn({"invalid": "Invalid PDF", "blank": "OCR", "encrypted": "encrypted"}[mode], result.stderr)
