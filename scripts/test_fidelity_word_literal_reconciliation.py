import copy
from pathlib import Path
import tempfile
import unittest
from zipfile import ZipFile
from xml.sax.saxutils import escape

import test_fidelity_native_reconciliation as fixtures
from fidelity_gate import page_structure
from fidelity_styles import compare_styles
from fidelity_native_reconciliation import TEXT_FAILURE
from fidelity_word_sizes import native_word_size_pages
from fidelity_word_literal_reconciliation import reconcile_word_comparisons

NS="http://schemas.openxmlformats.org/wordprocessingml/2006/main"


class WordLiteralReconciliationTest(unittest.TestCase):
    def setUp(self):
        fixture=fixtures.NativeComparisonReconciliationTest();fixture.setUp()
        self.source=fixture.source;self.dom=fixture.dom;self.native=fixture.native;self.saved=fixture.saved
        self.temp=tempfile.TemporaryDirectory();self.addCleanup(self.temp.cleanup)
        self.docx=Path(self.temp.name)/"export.docx"
        self.write_xml(self.run_xml(self.dom["text"]))

    def run_xml(self,value,extra="",properties=""):
        return '<w:r><w:rPr><w:sz w:val="20"/>'+properties+'</w:rPr><w:t>'+escape(value)+'</w:t>'+extra+'</w:r>'

    def write_xml(self,runs,extra_paragraph=""):
        with ZipFile(self.docx,"w") as z:
            z.writestr("word/document.xml",'<w:document xmlns:w="'+NS+'"><w:body><w:p>'+runs+'</w:p>'+extra_paragraph+'</w:body></w:document>')

    def report(self,a,b,word=False,raster=True):
        structure=page_structure(a,b)
        sizes=native_word_size_pages(self.docx,[b])[0] if word else None
        style=compare_styles(a["styleRuns"],b["styleRuns"],a["text"],b["text"],word_half_points=sizes)
        passed=structure["passed"] and style["passed"] and raster
        return dict(passed=passed,expected_page_count=1,actual_page_count=1,pages=[
            dict(page=1,passed=passed,structure=structure,style=style,raster=dict(passed=raster,changed_percent=8 if raster else 11))])

    def arguments(self):
        return dict(source_pages=[self.source],preview_pages=[self.dom],native_pages=[self.native],saved_children=self.saved,
            source_preview=self.report(self.source,self.dom),preview_native=self.report(self.dom,self.native,word=True,raster=False),
            source_native=self.report(self.source,self.native,word=True),docx=self.docx,source_format="tex",renderer="libreoffice",
            source_revision=1,preview_revision=1,native_revision=1,selection="same-as-saved")

    def test_exact_editable_literal_and_measured_geometry_preserve_all_visual_reports(self):
        args=self.arguments();before=copy.deepcopy((args["source_preview"],args["preview_native"],args["source_native"]))
        result,proof=reconcile_word_comparisons(**args)
        self.assertEqual((args["source_preview"],args["preview_native"],args["source_native"]),before)
        self.assertEqual(len(proof),1)
        self.assertTrue(result["pages"][0]["structure"]["passed"])
        self.assertFalse(result["passed"]);self.assertFalse(result["pages"][0]["passed"])
        row=result["pages"][0];old=before[1]["pages"][0]
        self.assertEqual(row["raster"],old["raster"]);self.assertEqual(row["style"],old["style"])
        self.assertEqual(row["structure"]["raw_failures"],[TEXT_FAILURE])
        self.assertEqual(row["structure"]["raw_text_differences"],old["structure"]["text_differences"])
        self.assertEqual(proof[0]["verified_literal_hyphen_wraps"][0]["token"],"month-end")
        self.assertTrue(proof[0]["editable_word"]["literal_in_single_word_text"])

    def test_xml_whitespace_break_split_or_hidden_are_not_literal_proof(self):
        for runs in [self.run_xml("Reduced month- end review delays."),
                     self.run_xml("Reduced month-")+self.run_xml("end review delays."),
                     self.run_xml(self.dom["text"],extra="<w:br/>"),
                     self.run_xml(self.dom["text"],properties="<w:vanish/>")]:
            self.write_xml(runs);args=self.arguments()
            result,proof=reconcile_word_comparisons(**args)
            self.assertFalse(proof);self.assertEqual(result,args["preview_native"])

    def test_wrong_renderer_revision_size_or_measured_geometry_rejected(self):
        for changes in [dict(renderer="lualatex"),dict(source_format="pdf"),dict(native_revision=2),
                        dict(selection="approved-reflow"),dict(saved_children=[])]:
            args=self.arguments();args.update(changes)
            self.assertFalse(reconcile_word_comparisons(**args)[1])
        args=self.arguments();wrong=copy.deepcopy(self.native)
        wrong["literalHyphenWraps"][0]["hyphenRect"][3]+=4
        args.update(native_pages=[wrong],preview_native=self.report(self.dom,wrong,word=True),
                    source_native=self.report(self.source,wrong,word=True))
        self.assertFalse(reconcile_word_comparisons(**args)[1])
        args=self.arguments();self.write_xml(self.run_xml(self.dom["text"]).replace('w:val="20"','w:val="19"'))
        self.assertFalse(reconcile_word_comparisons(**args)[1])

    def test_other_text_link_and_style_failures_never_corrected(self):
        for key,value in [("size",[600,841.89]),("links",["https://example.test/"]),("images",1)]:
            args=self.arguments();wrong=copy.deepcopy(self.native);wrong[key]=value
            args.update(native_pages=[wrong],preview_native=self.report(self.dom,wrong,word=True),
                source_native=self.report(self.source,wrong,word=True))
            self.assertFalse(reconcile_word_comparisons(**args)[1])
        args=self.arguments();wrong=copy.deepcopy(self.native);wrong["styleRuns"][0]["color"]="#ff0000"
        args.update(native_pages=[wrong],preview_native=self.report(self.dom,wrong,word=True),
                    source_native=self.report(self.source,wrong,word=True))
        self.assertFalse(reconcile_word_comparisons(**args)[1])


if __name__=="__main__":unittest.main()
