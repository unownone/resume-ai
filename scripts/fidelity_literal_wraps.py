"""Strict, optional DOM↔PDF layout separator reconciliation.

Only a literal ASCII hyphen whose adjacent DOM characters and independently
extracted PDF glyphs cross the same line boundary can explain a PDF extraction
separator. Never dehyphenate, change punctuation, or accept missing characters.
"""
import math
import re


def valid_rect(rect):
    return (isinstance(rect,list) and len(rect)==4 and
            all(isinstance(x,(int,float)) and math.isfinite(x) for x in rect) and
            rect[2]>rect[0] and rect[3]>rect[1])


def wraps_geometry(w):
    a,b=w.get("hyphenRect"),w.get("rightRect")
    return (valid_rect(a) and valid_rect(b) and b[0]<a[0] and
            (a[3]-a[1])*.2<b[1]-a[1]<(a[3]-a[1])*4)


def same_geometry(a,b):
    if not wraps_geometry(a) or not wraps_geometry(b):return False
    # Rectangular glyph metrics are extracted independently by DOM Range and
    # PyMuPDF, using the existing point-coordinate geometry tolerances.
    for key in ("hyphenRect","rightRect"):
        x,y=a[key],b[key]
        if abs(x[0]-y[0])>2 or abs(x[2]-y[2])>2 or abs(x[1]-y[1])>3 or abs(x[3]-y[3])>3:return False
    return True


def reconcile_literal_wraps(expected_text,actual_text,dom,pdf):
    if not isinstance(dom,list) or not isinstance(pdf,list) or len(dom)>64 or len(pdf)>64:return actual_text,[]
    expected=expected_text.split();actual=actual_text.split();proofs=[]
    if len(expected)>100000 or len(actual)>100000:return actual_text,[]
    for witness in dom:
        if not isinstance(witness,dict):continue
        token,left,right=(witness.get(k) for k in ("token","left","right"))
        if not all(isinstance(x,str) for x in (token,left,right)):continue
        if len(token)>80 or not re.fullmatch(r"[A-Za-z0-9]+(?:-[A-Za-z0-9]+)+",token):continue
        if not left.endswith("-") or not right or left+right!=token or expected.count(token)!=1:continue
        if sum(isinstance(v,dict) and v.get("token")==token for v in dom)!=1:continue
        if actual.count(token):continue
        positions=[i for i in range(len(actual)-1) if actual[i:i+2]==[left,right]]
        if len(positions)!=1:continue
        matches=[v for v in pdf if isinstance(v,dict) and v.get("left")==left and v.get("right")==right]
        if len(matches)!=1 or not same_geometry(witness,matches[0]):continue
        i=positions[0];actual[i:i+2]=[token]
        proofs.append({"token":token,"left":left,"right":right,"domRect":[witness["hyphenRect"],witness["rightRect"]],"pdfRect":[matches[0]["hyphenRect"],matches[0]["rightRect"]]})
    corrected=" ".join(actual)
    # Do not silently hide even one additional difference; all other tokens
    # and their order must be independently identical for this exception.
    return (corrected,proofs) if proofs and corrected==expected_text else (actual_text,[])
