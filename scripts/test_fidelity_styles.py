import unittest
from fidelity_styles import compare_styles
from fidelity_link_findings import bounded_link_findings
class StyleTests(unittest.TestCase):
    def test_actual_style_proof_and_exact_text_coverage(self):
        run=dict(text='Café',color='#123456',fontVerified=True,bold=False,italic=True,sizePt=10,family='ABCDEF+Inter-Italic')
        self.assertTrue(compare_styles([run],[run|{'family':'Inter-Italic'}],'Café','Café')['passed'])
        for changed in [dict(fontVerified=False),dict(color='#123457'),dict(bold=True),dict(italic=False),dict(sizePt=10.21),dict(family='Raleway-Italic'),dict(text='Caf')]:
            self.assertFalse(compare_styles([run],[run|changed],'Café','Café')['passed'])
    def test_wrapped_fragment_and_two_way_geometry(self):
        href='https://example.test'; page=lambda rows:dict(size=[100,100],links=[href]*len(rows),linkRects=[dict(target=href,rect=r) for r in rows])
        a=page([[10,10,40,20],[10,25,30,35]])
        b=page([[10,10,25,20],[25,10,40,20],[10,25,30,35]])
        self.assertFalse(bounded_link_findings(a,b))
        self.assertTrue(bounded_link_findings(a,page([[10,10,40,20]])))
        self.assertTrue(bounded_link_findings(a,page([[1,1,95,90]])))
        with self.assertRaises(ValueError):bounded_link_findings(a,page([[10,10,110,20]]))
