"""Static embedded TrueType evidence for a registered style-bit ambiguity.

An extracted PDF text span's heuristic bold bit is not necessarily an authored
face's OpenType style-linking flag. A correction requires exact independently
pinned font bytes, an unambiguous embedding and actual glyph outlines/metrics.
No font-name-only aliases, inferred boldness by weight, or synthetic stroke.
See https://learn.microsoft.com/en-us/typography/opentype/spec/head
and https://learn.microsoft.com/en-us/typography/opentype/spec/recom#style-bits:
head.macStyle and OS/2.fsSelection style bits agree; head is the backward
compatible witness where a subset omits OS/2.
"""
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
from fontTools.ttLib import TTFont, TTLibError
from struct import error as StructError
from fidelity_styles import family, stream

ROOT=Path(__file__).resolve().parent.parent
MAX_FONT=2_000_000
MAX_CHARS=20000
# Reviewed face used by web/resume-fonts.css. The immutable asset digest
# supplements the integrity-pinned npm tarball; builds cannot silently swap it.
REGISTERED={
 'instrumentsanssemibold': {
  'package':'@fontsource/instrument-sans','version':'5.3.1',
  'integrity':'sha512-7hsh0pFGn3jEAUkN5cxGUurdRQiUr/6RTdDbLMVpSk7Xj5gNnp2U81cwghtlzsb7cUJhZB5/ahVDzJhthaZcvg==',
  'asset':'files/instrument-sans-latin-600-normal.woff',
  'sha256':'9b4ce1f2b26be7cb087fd87d6f99a202136292ec820af75bd38ab9e53895cf28',
  'weightClass':600,
 },
}

def registered(name):
    try:return family(name) in REGISTERED
    except ValueError:return False

def load_source(face):
    spec=REGISTERED[face]
    key='node_modules/'+spec['package']
    lock=json.loads((ROOT/'package-lock.json').read_text())['packages'][key]
    if (lock.get('version'),lock.get('integrity'))!=(spec['version'],spec['integrity']):
        raise ValueError('Unverified font package lock')
    path=ROOT/key/spec['asset']
    if path.stat().st_size>MAX_FONT:raise ValueError('Static font too large')
    raw=path.read_bytes()
    if sha256(raw).hexdigest()!=spec['sha256']:raise ValueError('Unverified static font asset')
    return raw,spec

def _glyph_equal(embedded,source,embedded_name,source_name):
    if embedded['hmtx'][embedded_name]!=source['hmtx'][source_name]:return False
    ea=embedded['glyf'][embedded_name].getCoordinates(embedded['glyf'])
    sa=source['glyf'][source_name].getCoordinates(source['glyf'])
    return (ea[0]==sa[0] and ea[1]==sa[1] and ea[2]==sa[2])

def prove_static_style(face,embedded_bytes,traces,span_text):
    """Return independent proof, or None on any unsupported/ambiguous input."""
    try:
        if face not in REGISTERED or not embedded_bytes or len(embedded_bytes)>MAX_FONT:return None
        raw,spec=load_source(face)
        with TTFont(BytesIO(raw)) as source, TTFont(BytesIO(embedded_bytes)) as embedded:
            required={'head','glyf','hmtx','maxp'}
            if not required.issubset(source.keys()) or not required.issubset(embedded.keys()):return None
            if 'fvar' in source or 'fvar' in embedded or 'gvar' in embedded or 'OS/2' not in source or 'name' not in source:return None
            if family(source['name'].getDebugName(6))!=face:return None
            os2=source['OS/2'];style=source['head'].macStyle
            bold,italic=bool(style&1),bool(style&2)
            if os2.usWeightClass!=spec['weightClass'] or bool(os2.fsSelection&32)!=bold or bool(os2.fsSelection&1)!=italic:return None
            if embedded['head'].macStyle!=style or embedded['head'].unitsPerEm!=source['head'].unitsPerEm:return None
            if 'OS/2' in embedded:
                e=embedded['OS/2']
                if (e.usWeightClass,bool(e.fsSelection&32),bool(e.fsSelection&1))!=(os2.usWeightClass,bold,italic):return None
            if 'name' in embedded and family(embedded['name'].getDebugName(6))!=face:return None
            cmap=source.getBestCmap()
            glyph_count=0;observed=[]
            for trace in traces:
                if family(trace.get('font'))!=face or trace.get('type')!=0 or trace.get('opacity')!=1:return None
                for char in trace['chars']:
                    u,g=char[:2]
                    glyph_count+=1
                    if glyph_count>MAX_CHARS or not isinstance(u,int) or not isinstance(g,int) or u not in cmap or g<0 or g>=embedded['maxp'].numGlyphs:return None
                    if not _glyph_equal(embedded,source,embedded.getGlyphName(g),cmap[u]):return None
                    observed.append(chr(u))
            if not glyph_count or stream(''.join(observed))!=stream(span_text):return None
            return dict(sourceSha256=spec['sha256'],embeddedSha256=sha256(embedded_bytes).hexdigest(),
                        weightClass=os2.usWeightClass,macStyle=style,bold=bold,italic=italic,glyphCount=glyph_count)
    except (OSError,ValueError,TypeError,KeyError,IndexError,OverflowError,RuntimeError,AssertionError,TTLibError,StructError):
        return None

def verified_page_styles(page, doc):
    """Registered face keys with a proof or None; unsupported proof is red.

    Use each page's actual resource xrefs, not a unique-looking face label.
    """
    candidates={}
    for font in page.get_fonts(full=True):
        name=font[3]
        if registered(name):candidates.setdefault(family(name),set()).add(font[0])
    if not candidates:return {}
    spans=[s for b in page.get_text('dict')['blocks'] for l in b.get('lines',[]) for s in l['spans']]
    traces=page.get_texttrace()
    results={}
    for face,xrefs in candidates.items():
        results[face]=None
        if len(xrefs)!=1:continue
        try:
            name,ext,_,data=doc.extract_font(next(iter(xrefs)))
            if ext!='ttf' or family(name)!=face:continue
            content=''.join(s['text'] for s in spans if registered(s['font']) and family(s['font'])==face)
            relevant=[t for t in traces if registered(t.get('font')) and family(t['font'])==face]
            results[face]=prove_static_style(face,data,relevant,content)
        except (ValueError,RuntimeError,TypeError):pass
    return results
