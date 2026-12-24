import tempfile
import unittest
import zipfile
from pathlib import Path

from fidelity_styles import compare_styles
from fidelity_word_sizes import native_word_size_pages


class NativeWordSizeTests(unittest.TestCase):
    def setUp(self):
        self.run = dict(text="Title", color="#123456", fontVerified=True, bold=True,
                        italic=False, family="Inter-Bold", sizePt=24.787)
        self.actual = self.run | {"sizePt": 25.0}
        self.proof = [(c, 50) for c in "Title"]

    def test_nearest_only_and_exact_document_evidence(self):
        raw = compare_styles([self.run], [self.actual])
        self.assertFalse(raw["passed"])
        accepted = compare_styles([self.run], [self.actual], word_half_points=self.proof)
        self.assertTrue(accepted["passed"])
        self.assertEqual(accepted["word_nearest_half_point"]["accepted_characters"], 5)
        self.assertEqual(accepted["word_nearest_half_point"]["raw_mismatches"], 5)
        for actual, proof in [
            (self.actual | {"sizePt": 24.5}, [(c, 49) for c in "Title"]),
            (self.actual | {"sizePt": 24.99}, self.proof),
            (self.actual, [(c, 49) for c in "Title"]),
            (self.actual | {"family": "Raleway-Bold"}, self.proof),
            (self.actual | {"color": "#123457"}, self.proof),
            (self.actual | {"fontVerified": False}, self.proof),
            (self.actual | {"bold": False}, self.proof),
            (self.actual | {"italic": True}, self.proof),
            (self.actual, self.proof[:-1]),
            (self.actual, [(c, 50) for c in "Wrong"]),
        ]:
            self.assertFalse(compare_styles([self.run], [actual], word_half_points=proof)["passed"])
        # Other formats retain the pre-existing size tolerance; no global flag.
        self.assertFalse(compare_styles([self.run], [self.actual])["passed"])

    def test_run_character_and_page_bindings(self):
        root = '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p>{}</w:p></w:body></w:document>'
        def run(text, size):
            return f'<w:r><w:rPr><w:sz w:val="{size}"/></w:rPr><w:t>{text}</w:t></w:r>'
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp) / "test.docx"
            def write(body):
                with zipfile.ZipFile(p, "w") as z:
                    z.writestr("word/document.xml", root.format(body))
            pages = [{"text":"Ti", "styleRuns":[self.actual | {"text":"Ti"}]},
                     {"text":"tle", "styleRuns":[self.actual | {"text":"tle"}]}]
            write(run("Ti",50) + run("tle",50))
            self.assertEqual(native_word_size_pages(p,pages),[self.proof[:2],self.proof[2:]])
            for bad in [run("ti",50)+run("tle",50),run("Ti","25pt")+run("tle",50),run("TitleX",50),'<w:r><w:t>Title</w:t></w:r>']:
                write(bad)
                with self.assertRaises(ValueError): native_word_size_pages(p,pages)
