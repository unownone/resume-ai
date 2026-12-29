"""Verified per-character style evidence; no CSS-requested or unembedded face guesses."""
import math,re,unicodedata
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP, localcontext
SIZE_PT_TOLERANCE=.15

# https://www.w3.org/TR/css-color-4/#color-function and #serializing-color-function:
# CSS Color Level 4: color(srgb ...) uses the same
# nonlinear sRGB space as hex/rgb. Our PDF evidence stores an eight-bit
# integer for each component. Quantize to exactly that representation,
# not a per-channel tolerance; never clip/gamut-map or discard alpha.
_CSS_NUMBER=r'[+-]?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?%?'
_SRGB=re.compile(r'color\(srgb\s+('+_CSS_NUMBER+r')\s+('+_CSS_NUMBER+r')\s+('+_CSS_NUMBER+r')(?:\s*/\s*('+_CSS_NUMBER+r'))?\s*\)')
def _normalized_component(token):
    if len(token)>32:raise ValueError('Unverified text color')
    try:
        value=Decimal(token.rstrip('%'))
        if not value.is_finite() or abs(value.as_tuple().exponent)>128:raise ValueError('Unverified text color')
        if token.endswith('%'):value/=100
        if not 0<=value<=1:raise ValueError('Unverified text color')
        return value
    except (InvalidOperation,OverflowError):raise ValueError('Unverified text color') from None

def _opaque_srgb(value):
    if len(value)>160:return None
    match=_SRGB.fullmatch(value)
    if not match:return None
    with localcontext() as ctx:
        ctx.prec=80
        red,green,blue=(_normalized_component(v) for v in match.groups()[:3])
        if match[4] is not None and _normalized_component(match[4])!=1:raise ValueError('Unverified text color')
        return '#'+''.join(f'{int((v*255).to_integral_value(rounding=ROUND_HALF_UP)):02x}' for v in (red,green,blue))

def color(value):
    if isinstance(value,str):
        if re.fullmatch(r'#[0-9a-fA-F]{6}',value): return value.lower()
        m=re.fullmatch(r'rgb\(\s*(\d+),\s*(\d+),\s*(\d+)\s*\)',value)
        if m and all(0<=int(x)<=255 for x in m.groups()): return '#'+''.join(f'{int(x):02x}' for x in m.groups())
        srgb=_opaque_srgb(value)
        if srgb is not None:return srgb
    raise ValueError('Unverified text color')

def family(value):
    if not isinstance(value,str) or not value.strip(): raise ValueError('Unverified actual font face')
    name=re.sub(r'^[A-Z]{6}\+','',value.strip().strip("\"'"))
    if ',' in name or not re.fullmatch(r'[A-Za-z0-9 _.-]+',name):raise ValueError('Unverified actual font face')
    face=re.sub(r'[^a-z0-9]','',name.lower())
    for known in ('inter','instrumentsans','notosans','spacegrotesk','sourceserif4','raleway'):
        if face==known:return known+'regular'
    if not face:raise ValueError('Unverified actual font face')
    return face

def stream(text):return ''.join(c for c in unicodedata.normalize('NFC',text) if not c.isspace() and c!='•')

def characters(runs):
    if not isinstance(runs,list):raise ValueError('Style runs not observed')
    chars=[]
    for run in runs:
        if run.get('fontVerified') is not True or not isinstance(run.get('text'),str):raise ValueError('Observed glyph face or transformed text unavailable')
        size=run['sizePt']
        if isinstance(size,bool) or not isinstance(size,(int,float)) or not math.isfinite(size) or size<=0 or not isinstance(run['bold'],bool) or not isinstance(run['italic'],bool):raise ValueError('Unverified text size/flags')
        style=(color(run['color']),run['bold'],run['italic'],size,family(run['family']))
        chars.extend((c,*style) for c in stream(run['text']))
    return chars

def compare_styles(expected,actual,expected_text=None,actual_text=None,*,word_half_points=None):
    try:
        a,b=characters(expected),characters(actual)
        at,bt=''.join(x[0] for x in a),''.join(x[0] for x in b)
        if (expected_text is not None and at!=stream(expected_text)) or (actual_text is not None and bt!=stream(actual_text)):return dict(passed=False,reason='style_evidence_does_not_cover_rendered_text')
        if not a or not b:return dict(passed=False,reason='empty_style_evidence')
        if at!=bt:return dict(passed=False,reason='style_text_alignment_differs',expected_characters=len(a),actual_characters=len(b))
        count=0;examples=[];quantized=0;rounding_examples=[]
        if word_half_points is not None and (len(word_half_points)!=len(b) or any(
            not isinstance(row,(tuple,list)) or len(row)!=2 or row[0]!=right[0] or type(row[1]) is not int
            for row,right in zip(word_half_points,b))):
            return dict(passed=False,reason='word_half_point_evidence_does_not_cover_rendered_text')
        for i,(left,right) in enumerate(zip(a,b)):
            same_other=left[1:4]==right[1:4] and left[5]==right[5]
            size_bad=abs(left[4]-right[4])>SIZE_PT_TOLERANCE
            if same_other and size_bad and word_half_points is not None:
                # User-approved Word-only representational exception: the exact
                # nearest integer half-point in the downloaded run AND the
                # independently observed native PDF size must both corroborate.
                nearest=math.floor(left[4]*2+.5)
                if word_half_points[i][1]==nearest and abs(right[4]-nearest/2)<=.0001 and abs(left[4]-nearest/2)<=.2500001:
                    quantized+=1
                    if len(rounding_examples)<8:rounding_examples.append(dict(index=i,expected=left,actual=right,word_half_points=nearest))
                    continue
            if not same_other or size_bad:
                count+=1
                if len(examples)<8:examples.append(dict(index=i,expected=left,actual=right))
        result=dict(passed=count==0,character_count=len(a),mismatches=count,examples=examples,size_tolerance_pt=SIZE_PT_TOLERANCE)
        if word_half_points is not None:
            result.update(word_nearest_half_point=dict(policy='nearest-native-half-point-only',accepted_characters=quantized,
                raw_mismatches=count+quantized,examples=rounding_examples))
        return result
    except (TypeError,KeyError,ValueError,OverflowError) as exc:return dict(passed=False,reason='unavailable_style_evidence',detail=str(exc))
