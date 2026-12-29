"""Exact static font evidence controls; no downloaded PDF fixture required."""
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
import json
import unittest
from copy import deepcopy
from unittest.mock import patch
import fitz
from fontTools.ttLib import TTFont
from fidelity_static_fonts import load_source, REGISTERED, prove_static_style, verified_page_styles
from fidelity_styles import compare_styles
import importlib.util

# The actual shared PDF extractor must use the proof, not just unit helpers.
spec=importlib.util.spec_from_file_location('matrix',Path(__file__).with_name('check-transfer-matrix.py'))
matrix=importlib.util.module_from_spec(spec);spec.loader.exec_module(matrix)
FACE='instrumentsanssemibold'
NAME='InstrumentSans-SemiBold'
TEXT='PROFILE'

def synthetic_pdf(*,changed_outline=False,changed_advance=False,stroke=False,opacity=1,actual_bold=False,forged_flags=False):
    raw,_=load_source(FACE)
    if actual_bold:
        path=Path(__file__).resolve().parent.parent/'node_modules/@fontsource/instrument-sans/files/instrument-sans-latin-700-normal.woff'
        font_bytes=path.read_bytes()
    else:font_bytes=raw
    with TTFont(BytesIO(font_bytes)) as f:
        if actual_bold:
            # A real bundled 700 face relabelled as the registered 600. Even
            # forged font metadata cannot substitute for actual glyph proof.
            with TTFont(BytesIO(raw)) as reference:
                f['name']=deepcopy(reference['name'])
                if forged_flags:
                    f['head'].macStyle=reference['head'].macStyle
                    f['OS/2'].usWeightClass=reference['OS/2'].usWeightClass
                    f['OS/2'].fsSelection=reference['OS/2'].fsSelection
        glyph=f.getBestCmap()[ord('P')]
        if changed_outline:
            outline=f['glyf'][glyph]
            x,y=outline.coordinates[0];outline.coordinates[0]=(x+5,y)
        if changed_advance:
            w,lsb=f['hmtx'][glyph];f['hmtx'][glyph]=(w+5,lsb)
        f.flavor=None
        buf=BytesIO();f.save(buf)
    with fitz.open() as doc:
        page=doc.new_page(width=200,height=200)
        xref=page.insert_font(fontname='semi',fontbuffer=buf.getvalue())
        page.insert_text((20,30),TEXT,fontname='semi',fontsize=12,render_mode=2 if stroke else 0,fill_opacity=opacity)
        # Set the PDF label to the same actual face name on all controls;
        # the negative files still contain independently altered outlines.
        doc.xref_set_key(xref,'BaseFont','/'+NAME)
        return doc.tobytes()

class StaticFaceTests(unittest.TestCase):
    def test_embedded_static_semibold_proof_is_not_the_pdf_heuristic_bit(self):
        with fitz.open(stream=synthetic_pdf(),filetype='pdf') as doc:
            spans=doc[0].get_text('dict')['blocks'][0]['lines'][0]['spans']
            self.assertTrue(spans[0]['flags']&16) # native heuristic says bold
            proof=verified_page_styles(doc[0],doc)[FACE]
            self.assertEqual((proof['weightClass'],proof['macStyle'],proof['bold'],proof['glyphCount']),(600,0,False,len(TEXT)))
        with TemporaryDirectory() as d:
            path=Path(d)/'verified.pdf';path.write_bytes(synthetic_pdf())
            page=matrix.pdf_pages(path,Path(d),'real')[0]
            run=page['styleRuns'][0]
            self.assertTrue(run['fontVerified'])
            self.assertFalse(run['bold'])
            self.assertTrue(compare_styles([run],[run],TEXT,TEXT)['passed'])
            self.assertFalse(compare_styles([run|{'bold':True}],[run],TEXT,TEXT)['passed'])

    def test_same_label_wrong_glyph_and_synthetic_stroke_do_not_prove(self):
        for params in (dict(changed_outline=True),dict(changed_advance=True),dict(stroke=True),dict(opacity=.5),
                       dict(actual_bold=True),dict(actual_bold=True,forged_flags=True)):
            with self.subTest(params=params),fitz.open(stream=synthetic_pdf(**params),filetype='pdf') as doc:
                self.assertEqual(doc[0].get_fonts(full=True)[0][3],NAME)
                self.assertIsNone(verified_page_styles(doc[0],doc)[FACE])
            with TemporaryDirectory() as d:
                path=Path(d)/'unverified.pdf';path.write_bytes(synthetic_pdf(**params))
                page=matrix.pdf_pages(path,Path(d),'red')[0]
                self.assertTrue(page['styleRuns'])
                self.assertTrue(all(not r['fontVerified'] for r in page['styleRuns']))
                self.assertFalse(compare_styles(page['styleRuns'],page['styleRuns'])['passed'])

    def test_pdf_alpha_is_not_silently_discarded_for_other_embedded_faces(self):
        # A different, normally embedded face uses the original extraction;
        # independently observed non-opaque ink remains unavailable.
        path_to_400=Path(__file__).resolve().parent.parent/'node_modules/@fontsource/instrument-sans/files/instrument-sans-latin-400-normal.woff'
        with TTFont(path_to_400) as f:
            f.flavor=None
            buf=BytesIO();f.save(buf)
        with TemporaryDirectory() as d,fitz.open() as doc:
            page=doc.new_page(width=200,height=200)
            page.insert_font(fontname='other',fontbuffer=buf.getvalue())
            page.insert_text((20,30),TEXT,fontname='other',fontsize=12,fill_opacity=.5)
            path=Path(d)/'alpha.pdf';doc.save(path)
            observed=matrix.pdf_pages(path,Path(d),'alpha')[0]['styleRuns']
            self.assertTrue(observed)
            self.assertTrue(all(r['color'] is None for r in observed))
            self.assertFalse(compare_styles(observed,observed)['passed'])

    def test_unavailable_or_tampered_source_is_not_proof(self):
        with fitz.open(stream=synthetic_pdf(),filetype='pdf') as doc:
            xref=doc[0].get_fonts(full=True)[0][0]
            raw=doc.extract_font(xref)[3];traces=doc[0].get_texttrace()
            self.assertIsNone(prove_static_style(FACE,b'not a font',traces,TEXT))
            self.assertIsNone(prove_static_style(FACE,raw,traces,'OTHER'))
            self.assertIsNone(prove_static_style(FACE,raw,[],TEXT))
            entry=REGISTERED[FACE];key='node_modules/'+entry['package']
            with TemporaryDirectory() as d,patch('fidelity_static_fonts.ROOT',Path(d)):
                root=Path(d);asset=root/key/entry['asset'];asset.parent.mkdir(parents=True)
                (root/'package-lock.json').write_text(json.dumps({'packages':{key:{'version':entry['version'],'integrity':entry['integrity']}}}))
                asset.write_bytes(b'forged font')
                self.assertIsNone(prove_static_style(FACE,raw,traces,TEXT))

if __name__=='__main__': unittest.main()
