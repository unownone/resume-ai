import copy
import unittest
from fidelity_native_literal_wraps import reconcile_native_literal_wraps


class NativeLiteralWrapProofTest(unittest.TestCase):
    def setUp(self):
        self.expected="Reduced month-end review delays."
        self.native="Reduced month- end review delays."
        self.source=self.native
        # DOM Range includes browser font extents, not PDF font bbox.
        self.dom=dict(token="month-end",left="month-",right="end",blockId="b",
            hyphenRect=[530,100,534,113.5],rightRect=[42,112,48,125.5],
            hyphenBaselinePt=110.5,rightBaselinePt=122.5,
            hyphenBaselineWitness="direct",rightBaselineWitness="same-line-whitespace",
            hyphenBaselineProbeRect=[530,100,534,113.5],rightBaselineProbeRect=[58,112,60,125.5],
            fontVerified=True,family="NotoSans-Regular",sizePt=10,bold=False,italic=False)
        self.ref=dict(left="month-",right="end",realGlyphs=True,hyphenRect=[530.1,100.3,534.1,110.3],rightRect=[42.1,112.3,48.1,122.3],
            hyphenOrigin=[530.1,108],rightOrigin=[42.1,120],hyphenFont="NotoSans-Regular",rightFont="NotoSans-Regular",
            hyphenSizePt=10,rightSizePt=10,hyphenBold=False,rightBold=False,hyphenItalic=False,rightItalic=False)
        self.actual=copy.deepcopy(self.ref)
        self.saved=[dict(id="b",text=self.expected,richText=[dict(text=self.expected)])]

    def proof(self,**updates):
        args=dict(expected_text=self.expected,native_text=self.native,source_text=self.source,
            dom=[self.dom],source=[self.ref],native=[self.actual],saved_children=self.saved,
            source_style_verified=True,preview_style_verified=True)
        args.update(updates)
        return reconcile_native_literal_wraps(**args)

    def test_measured_baselines_accept_literal_separator_despite_different_box_bottom(self):
        corrected,proof=self.proof()
        self.assertEqual(corrected,self.expected);self.assertEqual(len(proof),1)
        self.assertEqual(proof[0]["blockId"],"b")
        self.assertEqual(proof[0]["nativeBaseline"],[108,120])

    def test_no_discretionary_hyphen_or_other_text_change(self):
        for kwargs in [
            dict(expected_text="Reduced monthend review delays."),
            dict(native_text="Reduced month- extra end review delays.",source_text="Reduced month- extra end review delays."),
            dict(native_text="Reduced month- end review.",source_text="Reduced month- end review."),
            dict(source_text=self.expected),
            dict(expected_text="Reduced month-end month-end review delays."),
            dict(native_text=self.native+" Extra"),
        ]:
            self.assertEqual(self.proof(**kwargs)[1],[])

    def test_source_native_actual_geometry_and_style_are_independent(self):
        for kwargs in [
            dict(source_style_verified=False),
            dict(preview_style_verified=False),
            dict(dom=[dict(self.dom,hyphenBaselinePt=113.2)]),
            dict(dom=[dict(self.dom,hyphenBaselinePt=float('nan'))]),
            dict(dom=[dict(self.dom,hyphenBaselinePt=None)]),
            dict(dom=[dict(self.dom,hyphenBaselineWitness="unverified")]),
            dict(dom=[dict(self.dom,rightBaselineProbeRect=[58,113,60,126.5])]),
            dict(dom=[dict(self.dom,hyphenBaselineProbeRect=[550,100,554,113.5])]),
            dict(dom=[dict(self.dom,fontVerified=False)]),
            dict(dom=[dict(self.dom,family="Inter-Regular")]),
            dict(dom=[dict(self.dom,hyphenRect=[534,100,538,113.5])]),
            dict(native=[dict(self.actual,hyphenOrigin=[530.1,112])]),
            dict(native=[dict(self.actual,rightRect=[535,112.3,541,122.3])]),
            dict(native=[dict(self.actual,hyphenItalic=True)]),
            dict(native=[dict(self.actual,hyphenSizePt=10.5)]),
            dict(source=[dict(self.ref,realGlyphs=False)]),
            dict(native=[dict(self.actual,realGlyphs=None)]),
            dict(source=[]),
            dict(native=[]),
            dict(source=[self.ref,self.ref]),
            dict(dom=[self.dom,self.dom]),
        ]:
            self.assertEqual(self.proof(**kwargs)[1],[])

    def test_unique_visible_saved_literal_is_mandatory(self):
        for saved in [
            [],
            [dict(id="different",text=self.expected)],
            [dict(id="b",text="Reduced monthend review delays.")],
            [dict(id="b",text=self.expected,hidden=True)],
            [dict(id="b",text=self.expected,richText=[dict(text="Different")])],
            [dict(id="b",text=self.expected),dict(id="extra",text="month-end")],
            [dict(id="b",text=self.expected),dict(id="b",text="duplicate ID")],
        ]:
            self.assertEqual(self.proof(saved_children=saved)[1],[])

if __name__=="__main__":
    unittest.main()
