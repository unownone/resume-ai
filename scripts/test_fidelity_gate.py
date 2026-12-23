"""Regression controls: the threshold is exclusive and per page, not averaged."""
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest
import zipfile
from PIL import Image

from fidelity_gate import compare_documents, compare_raster, page_structure


class StrictGateTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.reference = Image.new("RGB", (100,10),"white")
    def tearDown(self):
        self.tmp.cleanup()
    def changed(self, count, color=(254,255,255)):
        image = self.reference.copy()
        for i in range(count):
            image.putpixel((i % 100,i // 100), color)
        return image
    def evidence(self, path, **kwargs):
        return dict(raster=path, text="Engineer at Sample\nBuilt a service.", links=["https://example.test"], images=0, size=[75,7.5]) | kwargs
    def test_9_9_percent_passes_and_10_percent_fails(self):
        low=compare_raster(self.reference,self.changed(99))
        boundary=compare_raster(self.reference,self.changed(100))
        self.assertEqual(low["changed_percent"],9.9)
        self.assertTrue(low["passed"])
        self.assertEqual(boundary["changed_percent"],10)
        self.assertFalse(boundary["passed"])
        # A one-channel delta of one is changed. The diagnostic tolerance
        # must never masquerade as a release tolerance.
        self.assertEqual(boundary["diagnostic_delta_gt16_percent"],0)
    def test_one_bad_page_fails_not_average(self):
        paths=[self.root/f"{x}.png" for x in ["white","bad","good"]]
        self.reference.save(paths[0]); self.changed(100).save(paths[1]); self.reference.save(paths[2])
        gate=compare_documents([self.evidence(paths[0])]*3,[self.evidence(paths[2]),self.evidence(paths[1]),self.evidence(paths[2])],self.root/"diff")
        self.assertFalse(gate["passed"])
        self.assertEqual([p["raster"]["changed_percent"] for p in gate["pages"]],[0,10,0])
        self.assertTrue((self.root/"diff/comparison-2.png").exists())
    def test_dimensions_missing_pages_missing_raster_fail(self):
        self.assertFalse(compare_raster(self.reference,Image.new("RGB",(100,11),"white"))["passed"])
        path=self.root/"a.png"; self.reference.save(path)
        gate=compare_documents([self.evidence(path)]*2,[self.evidence(path)])
        self.assertFalse(gate["passed"]);self.assertEqual(gate["pages"][1]["reason"],"missing_page")
        missing=compare_documents([self.evidence(path)],[self.evidence(self.root/"absent.png")])
        self.assertFalse(missing["passed"]);self.assertEqual(missing["pages"][0]["reason"],"unavailable_evidence")
    def test_structure_does_not_disappear_in_white_area(self):
        p=self.root/"same.png"; self.reference.save(p)
        expected=self.evidence(p,images=1)
        for actual in [
            self.evidence(p,text="Engineer at Sample",images=1),
            self.evidence(p,links=[],images=1),
            self.evidence(p,images=0),
            self.evidence(p,images=None),
            self.evidence(p,images=1,size=[76,7.5]),
            self.evidence(p,text="Built a service. Engineer at Sample",images=1),
        ]:
            with self.subTest(actual=actual):
                gate=compare_documents([expected],[actual])
                self.assertTrue(gate["pages"][0]["raster"]["passed"])
                self.assertFalse(gate["passed"])
        self.assertFalse(page_structure(self.evidence(p,text="",links=[]),self.evidence(p,text="",links=[]))["passed"])
    def test_empty_documents_and_transparent_evidence_fail(self):
        self.assertFalse(compare_documents([],[])["passed"])
        self.assertFalse(compare_raster(self.reference,Image.new("RGBA",(100,10),(255,255,255,0)))["passed"])
    def test_exact_normalization_preserves_all_words_and_marks(self):
        p=self.root/"same.png"
        a=self.evidence(p,text="Engineer\n•  Café Example.")
        b=self.evidence(p,text="Engineer Cafe\u0301 Example.")
        self.assertTrue(page_structure(a,b)["passed"])
        self.assertFalse(page_structure(a,self.evidence(p,text="Engineer Café Example"))["passed"])
    def matrix_module(self):
        script=Path(__file__).with_name("check-transfer-matrix.py")
        spec=importlib.util.spec_from_file_location("matrix_test_import",script)
        module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
        return module
    def test_matrix_rejects_missing_or_wrong_download_artifacts(self):
        module=self.matrix_module()
        fake=self.root/"fake.docx"
        fake.write_bytes(b"%PDF-")
        with self.assertRaises(zipfile.BadZipFile):
            module.validate_artifact(fake,"docx")
        with zipfile.ZipFile(fake,"w") as z:
            z.writestr("main.tex", "fixture")
        with self.assertRaises(ValueError):
            module.validate_artifact(fake,"docx")
        module.validate_artifact(fake,"latex-zip")
        with self.assertRaises(ValueError):
            module.validate_artifact(fake,"pdf")
        with self.assertRaises(ValueError):
            module.resolve_evidence(self.root,dict(path="fake.docx",sha256="0"*64))
    def test_blocked_fixture_cannot_disappear_from_matrix(self):
        module=self.matrix_module()
        report=self.root/"blocked.json"
        report.write_text(json.dumps({"blocked":True,"reason":"Synthetic parser limit"}))
        ref={"path":report.name,"sha256":module.digest(report)}
        manifest=self.root/"manifest.json"
        manifest.write_text(json.dumps(dict(schemaVersion=1,dpi=96,rgb_tolerance=0,cases=[],
            blocked_cases=[dict(id="blocked-fixture",source_input=ref,source_reference_pdf=ref,report=ref)])))
        result=module.audit(manifest,self.root/"out")
        self.assertFalse(result["passed"])
        self.assertEqual(result["cases"]["blocked-fixture"],dict(passed=False,blocked=True,reason="Synthetic parser limit"))

    def test_replay_rejects_changed_reference_and_escape(self):
        script=Path(__file__).with_name("run-transfer-corpus.py")
        spec=importlib.util.spec_from_file_location("corpus_test_import",script)
        module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
        source=self.root/"reference.pdf"
        source.write_bytes(b"independent source bytes")
        correct={"path":"reference.pdf","sha256":module.digest(source)}
        module.pin(self.root,correct,self.root/"copy.pdf")
        self.assertEqual((self.root/"copy.pdf").read_bytes(),source.read_bytes())
        source.write_bytes(b"changed source")
        with self.assertRaises(ValueError):
            module.pin(self.root,correct,self.root/"bad.pdf")
        with self.assertRaises(ValueError):
            module.pin(self.root,dict(path="../outside.pdf",sha256="0"*64),self.root/"bad.pdf")

    def test_pinned_case_inventory_rejects_omission_and_replacement(self):
        module=self.matrix_module()
        ref=dict(path="source.pdf",sha256="a"*64)
        case=dict(id="known",source_format="pdf",source_input=ref,source_reference_pdf=ref)
        rejection=dict(kind="hostile-archive",source_input=ref)
        pins=dict(cases=[case],rejection_inputs=[rejection])
        module.validate_pinned_cases(dict(cases=[case],rejections=[rejection]),pins)
        with self.assertRaises(ValueError):module.validate_pinned_cases(dict(cases=[],rejections=[rejection]),pins)
        with self.assertRaises(ValueError):module.validate_pinned_cases(dict(cases=[case|{"source_reference_pdf":ref|{"sha256":"b"*64}}],rejections=[rejection]),pins)
        with self.assertRaises(ValueError):module.validate_pinned_cases(dict(cases=[case],rejections=[]),pins)

    def test_matrix_without_cases_fails_explicitly(self):
        module=self.matrix_module()
        manifest=self.root/"manifest.json"
        manifest.write_text(json.dumps(dict(schemaVersion=1,dpi=96,rgb_tolerance=0,cases=[])))
        result=module.audit(manifest,self.root/"out")
        self.assertFalse(result["passed"])
        self.assertIn("pdf",result["failures"][0])
        self.assertIn("tex",result["failures"][0])
        self.assertIn("zip",result["failures"][0])
        manifest.write_text(json.dumps(dict(schemaVersion=1,dpi=96,rgb_tolerance=16,cases=[])))
        with self.assertRaises(ValueError):
            module.audit(manifest,self.root/"out")



class VerifiedLiteralWrapTest(unittest.TestCase):
    def test_only_independently_witnessed_literal_wrap_can_pass(self):
        dom=dict(token="month-end",left="month-",right="end",hyphenRect=[530,100,534,110],rightRect=[42,112,48,122])
        pdf=dict(left="month-",right="end",hyphenRect=[530.2,100.1,534.1,110],rightRect=[42.1,112,48.1,122.1])
        common=dict(links=[],images=0,size=[612,792])
        a=dict(common,text="Reduced month-end review delays.",literalHyphenWraps=[dom])
        b=dict(common,text="Reduced month-\nend review delays.",literalHyphenWraps=[pdf])
        self.assertFalse(page_structure(a,b)["passed"])
        yes=page_structure(a,b,allow_verified_dom_wraps=True)
        self.assertTrue(yes["passed"]);self.assertEqual(len(yes["verified_literal_hyphen_wraps"]),1)
        for actual in [dict(b,literalHyphenWraps=[]),dict(b,text="Reduced month\nend review delays."),
                       dict(b,text="Reduced month-\nend delays."),
                       dict(b,text="Reduced month-\nend review delays.",literalHyphenWraps=[dict(pdf,rightRect=[535,100,542,110])]),
                       dict(b,text="Reduced month- extra end review delays."),
                       dict(b,text="Reduced month-\nend review delays.",links=["https://other.test"])]:
            self.assertFalse(page_structure(a,actual,allow_verified_dom_wraps=True)["passed"])
        self.assertFalse(page_structure(dict(a,text="Reduced month-end month-end review delays."),b,allow_verified_dom_wraps=True)["passed"])

if __name__=="__main__":
    unittest.main()
