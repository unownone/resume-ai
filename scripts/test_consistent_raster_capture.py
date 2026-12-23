"""Pure manifest/preflight controls, no Chromium or native rendering."""
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

spec=importlib.util.spec_from_file_location("render_transfer_case",Path(__file__).with_name("render-transfer-case.py"))
capture=importlib.util.module_from_spec(spec)
spec.loader.exec_module(capture)

class ConsistentRasterCapture(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.root=Path(self.tmp.name)
        (self.root/"reference.pdf").write_bytes(b"%PDF-fictional-source")
        (self.root/"export.pdf").write_bytes(b"%PDF-fictional-output")
        self.case=dict(source_reference_pdf=capture.evidence(self.root,"reference.pdf"),
                       outputs=[dict(format="pdf",rendered_pdf=capture.evidence(self.root,"export.pdf"))])
        self.browser=dict(browser="Chromium-fixture",browserExecutableSha256="a"*64)

    def tearDown(self):
        self.tmp.cleanup()

    def fake_run(self,args,cwd,log,timeout):
        req=json.loads((self.root/"consistent-raster-request.json").read_text())
        dest=self.root/"consistent-raster"
        dest.mkdir()
        documents={}
        for name,ref in req["documents"].items():
            p=dest/(name+"-1.png")
            p.write_bytes(name.encode())
            documents[name]=dict(pdf=ref,pages=[dict(page=1,raster=capture.evidence(self.root,str(p.relative_to(self.root))))])
        result={**req,"documents":documents}
        (dest/"evidence.json").write_text(json.dumps(result))

    def test_partial_native_inventory_keeps_reference_and_exact_successful_actual_pdf(self):
        with patch.object(capture,"run",side_effect=self.fake_run):
            result,descriptor=capture.consistent_rasters(self.root,self.case,self.browser)
        self.assertEqual(set(result["documents"]),{"reference","pdf"})
        self.assertEqual(result["documents"]["reference"]["pdf"],self.case["source_reference_pdf"])
        self.assertEqual(descriptor,capture.evidence(self.root,"consistent-raster/evidence.json"))

    def test_missing_identity_and_changed_input_never_launch_renderer(self):
        with patch.object(capture,"run") as run:
            with self.assertRaisesRegex(ValueError,"SHA-256"):
                capture.consistent_rasters(self.root,self.case,{"browser":"Chromium"})
            (self.root/"reference.pdf").write_bytes(b"%PDF-altered")
            with self.assertRaisesRegex(ValueError,"bytes changed"):
                capture.consistent_rasters(self.root,self.case,self.browser)
            run.assert_not_called()

    def test_raster_hash_mismatch_fails(self):
        def altered(*args,**kwargs):
            self.fake_run(*args,**kwargs)
            (self.root/"consistent-raster/reference-1.png").write_bytes(b"changed")
        with patch.object(capture,"run",side_effect=altered):
            with self.assertRaisesRegex(ValueError,"page evidence"):
                capture.consistent_rasters(self.root,self.case,self.browser)

if __name__=="__main__":
    unittest.main()
