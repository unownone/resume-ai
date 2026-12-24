import copy
import unittest
from fidelity_gate import page_structure
from fidelity_styles import compare_styles
from fidelity_native_reconciliation import reconcile_native_comparisons,TEXT_FAILURE


class NativeComparisonReconciliationTest(unittest.TestCase):
    def setUp(self):
        self.dom_text="Reduced month-end review delays."
        self.pdf_text="Reduced month- end review delays."
        glyph=dict(left="month-",right="end",realGlyphs=True,
            hyphenRect=[530.1,100.3,534.1,110.3],rightRect=[42.1,112.3,48.1,122.3],
            hyphenOrigin=[530.1,108],rightOrigin=[42.1,120],hyphenFont="NotoSans-Regular",rightFont="NotoSans-Regular",
            hyphenSizePt=10,rightSizePt=10,hyphenBold=False,rightBold=False,hyphenItalic=False,rightItalic=False)
        dom_glyph=dict(token="month-end",left="month-",right="end",blockId="b",
            hyphenRect=[530,100,534,113.5],rightRect=[42,112,48,125.5],
            hyphenBaselinePt=110.5,rightBaselinePt=122.5,hyphenBaselineWitness="direct",rightBaselineWitness="same-line-whitespace",
            hyphenBaselineProbeRect=[530,100,534,113.5],rightBaselineProbeRect=[58,112,60,125.5],
            fontVerified=True,family="NotoSans-Regular",sizePt=10,bold=False,italic=False)
        self.source=self.evidence(self.pdf_text,glyph)
        self.native=self.evidence(self.pdf_text,copy.deepcopy(glyph))
        self.dom=self.evidence(self.dom_text,dom_glyph)
        self.saved=[dict(id="b",text=self.dom_text,richText=[dict(text=self.dom_text)])]
    def evidence(self,text,glyph):
        style=dict(text=text,color="#000000",family="NotoSans-Regular",fontVerified=True,bold=False,italic=False,sizePt=10)
        return dict(text=text,styleRuns=[style],literalHyphenWraps=[glyph],links=[],images=0,size=[595.28,841.89])
    def report(self,a,b,raster=True):
        structure=page_structure(a,b);style=compare_styles(a["styleRuns"],b["styleRuns"],a["text"],b["text"])
        passed=structure["passed"] and style["passed"] and raster
        return dict(passed=passed,expected_page_count=1,actual_page_count=1,pages=[
            dict(page=1,passed=passed,structure=structure,style=style,raster=dict(passed=raster,changed_percent=8 if raster else 11))])
    def reconcile(self,**changes):
        args=dict(source_pages=[self.source],preview_pages=[self.dom],native_pages=[self.native],saved_children=self.saved,
            source_preview=self.report(self.source,self.dom),preview_native=self.report(self.dom,self.native),
            source_native=self.report(self.source,self.native),source_format="tex",renderer="lualatex",
            source_revision=1,preview_revision=1,native_revision=1,selection="same-as-saved")
        args.update(changes)
        return reconcile_native_comparisons(**args)
    def test_only_exact_symmetric_text_failure_is_corrected_and_raw_reports_remain(self):
        sp=self.report(self.source,self.dom);pn=self.report(self.dom,self.native);sn=self.report(self.source,self.native)
        before=copy.deepcopy((sp,pn,sn))
        a,b,proof=self.reconcile(source_preview=sp,preview_native=pn,source_native=sn)
        self.assertEqual((sp,pn,sn),before);self.assertEqual(len(proof),1)
        self.assertTrue(a["passed"]);self.assertTrue(b["passed"])
        for corrected,original in ((a,sp),(b,pn)):
            c,o=corrected["pages"][0],original["pages"][0]
            self.assertEqual(c["raster"],o["raster"]);self.assertEqual(c["style"],o["style"])
            self.assertEqual(c["structure"]["text_differences"],o["structure"]["text_differences"])
            self.assertEqual(c["structure"]["raw_text_differences"],o["structure"]["text_differences"])
            self.assertEqual(c["structure"]["raw_failures"],[TEXT_FAILURE]);self.assertEqual(c["structure"]["raw_passed"],False)
        self.assertEqual(proof[0]["verified_literal_hyphen_wraps"][0]["token"],"month-end")
    def test_raster_failure_stays_red(self):
        a,b,proof=self.reconcile(source_preview=self.report(self.source,self.dom,raster=False))
        self.assertFalse(a["passed"]);self.assertTrue(a["pages"][0]["structure"]["passed"]);self.assertTrue(b["passed"]);self.assertTrue(proof)
        self.assertEqual(a["pages"][0]["raster"]["changed_percent"],11)
    def test_no_wrong_source_renderer_selection_or_stale_revision(self):
        for kwargs in (dict(source_format="pdf"),dict(renderer="libreoffice"),dict(renderer="pdf"),
            dict(selection="approved-reflow"),dict(native_revision=2),dict(preview_revision=2),dict(source_revision=True),
            dict(native_pages=[]),dict(saved_children=[])):
            self.assertFalse(self.reconcile(**kwargs)[2],kwargs)
    def test_other_structure_or_style_failure_not_reconciled(self):
        for key,value in (("images",1),("size",[600,841.89]),("links",["https://example.test/"])):
            dom=copy.deepcopy(self.dom);dom[key]=value
            self.assertFalse(self.reconcile(preview_pages=[dom],source_preview=self.report(self.source,dom),preview_native=self.report(dom,self.native))[2],key)
        source,dom,native=map(copy.deepcopy,(self.source,self.dom,self.native))
        for page in (source,dom,native):
            page["links"]=["https://example.test/"];page["linkRects"]=[dict(target="https://example.test/",rect=[40,60,80,70])]
        dom["linkRects"][0]["rect"]=[100,100,150,110]
        self.assertFalse(self.reconcile(source_pages=[source],preview_pages=[dom],native_pages=[native],
            source_preview=self.report(source,dom),preview_native=self.report(dom,native),source_native=self.report(source,native))[2])
        wrong=copy.deepcopy(self.native);wrong["styleRuns"][0]["color"]="#ff0000"
        self.assertFalse(self.reconcile(native_pages=[wrong],preview_native=self.report(self.dom,wrong),source_native=self.report(self.source,wrong))[2])
        wrong=copy.deepcopy(self.native);wrong["literalHyphenWraps"][0]["hyphenOrigin"][1]=105
        self.assertFalse(self.reconcile(native_pages=[wrong],preview_native=self.report(self.dom,wrong),source_native=self.report(self.source,wrong))[2])
    def test_other_word_change_and_unverified_report_rejected(self):
        wrong=copy.deepcopy(self.native);wrong["text"]+=" Extra";wrong["styleRuns"][0]["text"]=wrong["text"]
        self.assertFalse(self.reconcile(native_pages=[wrong],preview_native=self.report(self.dom,wrong),source_native=self.report(self.source,wrong))[2])
        forged=self.report(self.source,self.native);forged["pages"][0]["structure"]["passed"]=False
        self.assertFalse(self.reconcile(source_native=forged)[2])
        changed=copy.deepcopy(self.dom);changed["literalHyphenWraps"][0]["hyphenBaselinePt"]=113.2
        self.assertFalse(self.reconcile(preview_pages=[changed],source_preview=self.report(self.source,changed),preview_native=self.report(changed,self.native))[2])


if __name__=="__main__":
    unittest.main()
