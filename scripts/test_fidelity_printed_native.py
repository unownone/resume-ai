"""The print gate adds, never substitutes, independently bound native proof."""
from copy import deepcopy
from pathlib import Path
import tempfile
import unittest
from PIL import Image

from fidelity_printed_native import compare_printed_native


class PrintedNativeGateTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.root=Path(self.tmp.name)
        self.white=Image.new("RGB",(100,10),"white")
        self.outputs={}
        for kind,renderer,tag in (("pdf","pdf","a"),("docx","libreoffice","b"),("latex-zip","lualatex","c")):
            artifact={"path":f"{kind}.download","sha256":tag*64}
            render=artifact if kind=="pdf" else {"path":f"{kind}.pdf","sha256":("d" if kind=="docx" else "e")*64}
            png=self.root/f"{kind}.png"
            self.white.save(png)
            page=dict(raster=png,text="Fictional resume",links=["https://example.test"],images=0,size=[75,7.5],
                styleRuns=[dict(text="Fictional resume",color="#123456",fontVerified=True,bold=False,italic=False,sizePt=10,family="Inter")])
            self.outputs[kind]=dict(manifest=dict(format=kind,revision=7,renderer=renderer,renderer_version="pinned",artifact=artifact,
                rendered_pdf=render,selection={"kind":"same-as-saved"}),rendered_pdf=self.root/render["path"],pages=[page],
                word_sizes=[[(c,20) for c in "Fictional resume" if not c.isspace()]] if kind=="docx" else None)
    def tearDown(self):
        self.tmp.cleanup()
    def compare(self,updates=None):
        return compare_printed_native(self.outputs if updates is None else updates,7,self.root/"diff")
    def test_separate_exact_print_and_native_artifacts_pass(self):
        r=self.compare()
        self.assertTrue(r["passed"])
        self.assertEqual(set(r["comparisons"]),{"docx","latex-zip"})
        self.assertEqual(r["strict_percent_exclusive"],10)
        self.assertEqual(r["rgb_tolerance"],0)
        for k,c in r["comparisons"].items():
            self.assertTrue(c["passed"])
            self.assertEqual(c["evidence"]["printed_pdf"],self.outputs["pdf"]["manifest"]["artifact"])
            self.assertEqual(c["evidence"]["native_artifact"],self.outputs[k]["manifest"]["artifact"])
            self.assertNotEqual(c["evidence"]["printed_pdf"],c["evidence"]["native_rendered_pdf"])
            self.assertTrue((self.root/f"diff/printed-pdf-to-{k}-1.png").is_file())
    def test_wrong_revision_renderer_selection_missing_or_reused_evidence_reject(self):
        for kind in ("pdf","docx","latex-zip"):
            x=deepcopy(self.outputs);del x[kind]
            self.assertFalse(self.compare(x)["passed"])
            for update in (dict(revision=8),dict(renderer="not-actual"),dict(selection={"kind":"approved-reflow"})):
                x=deepcopy(self.outputs);x[kind]["manifest"].update(update)
                self.assertFalse(self.compare(x)["passed"])
        x=deepcopy(self.outputs);x["docx"]["word_sizes"]=None
        self.assertFalse(self.compare(x)["passed"])
        x=deepcopy(self.outputs);x["pdf"]["manifest"]["rendered_pdf"]={"path":"replacement.pdf","sha256":"f"*64}
        self.assertFalse(self.compare(x)["passed"])
        for n in ("docx","latex-zip"):
            for field in ("rendered_pdf","digest","raster"):
                x=deepcopy(self.outputs)
                if field=="rendered_pdf":x[n]["rendered_pdf"]=x["pdf"]["rendered_pdf"]
                if field=="digest":x[n]["manifest"]["rendered_pdf"]["sha256"]=x["pdf"]["manifest"]["rendered_pdf"]["sha256"]
                if field=="raster":x[n]["pages"][0]["raster"]=x["pdf"]["pages"][0]["raster"]
                self.assertFalse(self.compare(x)["passed"])
    def test_word_nearest_half_point_only_uses_actual_editable_size_evidence(self):
        x=deepcopy(self.outputs)
        x["pdf"]["pages"][0]["styleRuns"][0]["sizePt"]=24.787
        x["latex-zip"]["pages"][0]["styleRuns"][0]["sizePt"]=24.787
        x["docx"]["pages"][0]["styleRuns"][0]["sizePt"]=25
        x["docx"]["word_sizes"]=[[(c,50) for c in "Fictional resume" if not c.isspace()]]
        self.assertTrue(self.compare(x)["passed"])
        x["docx"]["word_sizes"]=[[(c,49) for c in "Fictional resume" if not c.isspace()]]
        self.assertFalse(self.compare(x)["passed"])
    def test_per_page_rgb_zero_threshold_is_exclusive(self):
        for count,passed in ((99,True),(100,False)):
            image=self.white.copy()
            for i in range(count):image.putpixel((i%100,i//100),(254,255,255))
            image.save(self.outputs["docx"]["pages"][0]["raster"])
            r=self.compare()
            self.assertEqual(r["passed"],passed)
            self.assertEqual(r["comparisons"]["docx"]["pages"][0]["raster"]["changed_percent"],count/10)
    def test_identical_visuals_cannot_hide_text_style_link_geometry_or_page_mismatch(self):
        for changed in (dict(text="Fictional"),dict(text="resume Fictional"),dict(links=[]),dict(images=1),
                        dict(size=[76,7.5]),dict(styleRuns=[])):
            x=deepcopy(self.outputs);x["docx"]["pages"][0].update(changed)
            r=self.compare(x)
            self.assertFalse(r["passed"])
            self.assertTrue(r["comparisons"]["docx"]["pages"][0]["raster"]["passed"])
        x=deepcopy(self.outputs);x["latex-zip"]["pages"].append(deepcopy(x["latex-zip"]["pages"][0]))
        self.assertFalse(self.compare(x)["passed"])
        x=deepcopy(self.outputs);x["docx"]["pages"][0]["styleRuns"][0]["color"]="#123457"
        self.assertFalse(self.compare(x)["passed"])


if __name__=="__main__":
    unittest.main()
