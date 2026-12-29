import unittest
from fidelity_styles import color, compare_styles
from fidelity_link_findings import bounded_link_findings
class StyleTests(unittest.TestCase):
    def test_actual_style_proof_and_exact_text_coverage(self):
        run=dict(text='Café',color='#123456',fontVerified=True,bold=False,italic=True,sizePt=10,family='ABCDEF+Inter-Italic')
        self.assertTrue(compare_styles([run],[run|{'family':'Inter-Italic'}],'Café','Café')['passed'])
        for changed in [dict(fontVerified=False),dict(color='#123457'),dict(bold=True),dict(italic=False),dict(sizePt=10.21),dict(family='Raleway-Italic'),dict(text='Caf')]:
            self.assertFalse(compare_styles([run],[run|changed],'Café','Café')['passed'])
    def test_opaque_srgb_normalizes_only_exact_eight_bit_representation(self):
        for raw,expected in [('color(srgb 0.123137 0.173176 0.313882)','#1f2c50'),
            ('color(srgb .5 50% 5e-1 / 1)','#808080'),('color(srgb 0 1 100% / 100%)','#00ffff')]:
            self.assertEqual(color(raw),expected)
        run=dict(text='Café',color='color(srgb 0.123137 0.173176 0.313882)',fontVerified=True,bold=False,italic=False,sizePt=10,family='Inter-Regular')
        self.assertTrue(compare_styles([run],[run|{'color':'#1f2c50'}])['passed'])
        self.assertFalse(compare_styles([run],[run|{'color':'#1f2c51'}])['passed'])
        for value in ['color(srgb 0 0 0 / .99)','color(srgb 0 0 0 / none)','color(srgb -0.001 0 0)',
            'color(srgb 1.01 0 0)','color(display-p3 0 0 0)','color(srgb-linear 0 0 0)',
            'color(srgb none 0 0)','color(srgb NaN 0 0)','color(srgb 1e999 0 0)',
            'color(srgb 1,0,0)','color(srgb calc(1) 0 0)']:
            with self.subTest(value=value):
                with self.assertRaises(ValueError):color(value)
                self.assertFalse(compare_styles([run|{'color':value}],[run])['passed'])
    def test_wrapped_fragment_and_two_way_geometry(self):
        href='https://example.test'; page=lambda rows:dict(size=[100,100],links=[href]*len(rows),linkRects=[dict(target=href,rect=r) for r in rows])
        a=page([[10,10,40,20],[10,25,30,35]])
        b=page([[10,10,25,20],[25,10,40,20],[10,25,30,35]])
        self.assertFalse(bounded_link_findings(a,b))
        self.assertTrue(bounded_link_findings(a,page([[10,10,40,20]])))
        self.assertTrue(bounded_link_findings(a,page([[1,1,95,90]])))
        with self.assertRaises(ValueError):bounded_link_findings(a,page([[10,10,110,20]]))
