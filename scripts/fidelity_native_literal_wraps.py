"""Optional independently witnessed native literal-hyphen separator proof.

Not a visual gate exception. Call only after the immutable source and actual
native PDF have independently identical normalized text/reading order and
verified per-character source/native and preview/native styles. No changes to
existing RGB, size, x or y tolerances. DOM Range box bottoms and native font
bbox bottoms are different metric types; compare witnessed glyph baselines.
"""
import math
import re
from fidelity_literal_wraps import valid_rect, wraps_geometry, same_geometry
from fidelity_styles import family, SIZE_PT_TOLERANCE

TOKEN=re.compile(r"[A-Za-z0-9]+(?:-[A-Za-z0-9]+)+\Z")


def finite(value):
    return isinstance(value,(int,float)) and not isinstance(value,bool) and math.isfinite(value)


def origin(value):
    return isinstance(value,list) and len(value)==2 and all(finite(v) for v in value)


def close(value,other,tolerance):
    return finite(value) and finite(other) and abs(value-other)<=tolerance


def saved_literal(children,block_id,token):
    """Require one exact visible saved lexical token, not generated hyphenation."""
    if not isinstance(children,list) or not isinstance(block_id,str) or not block_id:return False
    stack=list(children);count=0;targets=[];seen=set()
    while stack:
        node=stack.pop()
        if not isinstance(node,dict) or not isinstance(node.get("id"),str) or node["id"] in seen or len(seen)>=600:return False
        seen.add(node["id"])
        if node.get("hidden"):continue
        text=node.get("text")
        if not isinstance(text,str) or len(text)>850000:return False
        n=text.split().count(token);count+=n
        if n:
            rich=node.get("richText")
            if rich is not None and (not isinstance(rich,list) or not all(isinstance(r,dict) and isinstance(r.get("text"),str) for r in rich)
                or "".join(r["text"] for r in rich)!=text):return False
            targets.extend([node["id"]]*n)
        nested=node.get("children",[])
        if not isinstance(nested,list):return False
        stack.extend(nested)
    return count==1 and targets==[block_id]


def comparable_wrap(dom,source,native):
    if not dom.get("fontVerified") is True or not source.get("realGlyphs") is True or not native.get("realGlyphs") is True or not all(wraps_geometry(w) for w in (dom,source,native)):
        return False
    # PDF source/native have the same metric types and retain the original
    # rectangle guard exactly. The DOM Range uses a different font extent.
    if not same_geometry(source,native):return False
    if not isinstance(dom.get("bold"),bool) or not isinstance(dom.get("italic"),bool):
        return False
    try:face=family(dom["family"])
    except (KeyError,ValueError,TypeError):return False
    previous={}
    for key,prefix in (("hyphenRect","hyphen"),("rightRect","right")):
        db=dom[key];sb=source[key];nb=native[key]
        if any(not close(db[i],r[i],2) for i in (0,2) for r in (sb,nb)):return False
        dbaseline=dom.get(prefix+"BaselinePt")
        kind=dom.get(prefix+"BaselineWitness");probe=dom.get(prefix+"BaselineProbeRect")
        # The browser records the actual measured probe rectangle. A
        # whitespace-boundary fallback can only witness the same line.
        if kind not in ("direct","same-line-whitespace") or not valid_rect(probe) or not all(close(probe[i],db[i],.02*72/96) for i in (1,3)):
            return False
        if kind=="direct" and not all(close(probe[i],db[i],.02*72/96) for i in (0,2)):
            return False
        so,no=source.get(prefix+"Origin"),native.get(prefix+"Origin")
        if not origin(so) or not origin(no) or not finite(dbaseline) or not db[1]<=dbaseline<=db[3]:
            return False
        if not close(so[0],no[0],2) or not close(dbaseline,so[1],3) or not close(dbaseline,no[1],3) or not close(so[1],no[1],3):
            return False
        for witness in (source,native):
            try:actual_face=family(witness[prefix+"Font"])
            except (KeyError,ValueError,TypeError):return False
            if actual_face!=face or not close(dom.get("sizePt"),witness.get(prefix+"SizePt"),SIZE_PT_TOLERANCE) or (
                witness.get(prefix+"Bold") is not dom["bold"] or witness.get(prefix+"Italic") is not dom["italic"]):
                return False
        current=(dbaseline,so[1],no[1])
        if previous:
            jumps=[a-b for a,b in zip(current,previous["baseline"])]
            if any(j<=0 for j in jumps) or not close(jumps[0],jumps[1],3) or not close(jumps[0],jumps[2],3) or not close(jumps[1],jumps[2],3):
                return False
        previous["baseline"]=current
    return True


def reconcile_native_literal_wraps(expected_text,native_text,source_text,dom,source,native,saved_children,*,source_style_verified=False,preview_style_verified=False):
    if source_style_verified is not True or preview_style_verified is not True or source_text!=native_text:
        return native_text,[]
    if not all(isinstance(v,str) for v in (expected_text,native_text,source_text)):
        return native_text,[]
    if not all(isinstance(w,list) and len(w)<=64 for w in (dom,source,native)):
        return native_text,[]
    expected=expected_text.split();actual=native_text.split();proofs=[]
    if len(expected)>100000 or len(actual)>100000:return native_text,[]
    for witness in dom:
        if not isinstance(witness,dict):continue
        token,left,right=(witness.get(k) for k in ("token","left","right"))
        if not all(isinstance(x,str) for x in (token,left,right)):continue
        if len(token)>80 or not TOKEN.fullmatch(token) or not left.endswith("-") or not right or left+right!=token:
            continue
        if expected.count(token)!=1 or actual.count(token) or not saved_literal(saved_children,witness.get("blockId"),token):
            continue
        if sum(isinstance(w,dict) and w.get("token")==token for w in dom)!=1:
            continue
        positions=[i for i in range(len(actual)-1) if actual[i:i+2]==[left,right]]
        if len(positions)!=1:continue
        source_matches=[w for w in source if isinstance(w,dict) and w.get("left")==left and w.get("right")==right]
        native_matches=[w for w in native if isinstance(w,dict) and w.get("left")==left and w.get("right")==right]
        if len(source_matches)!=1 or len(native_matches)!=1 or not comparable_wrap(witness,source_matches[0],native_matches[0]):
            continue
        i=positions[0];actual[i:i+2]=[token]
        s,n=source_matches[0],native_matches[0]
        proofs.append(dict(token=token,left=left,right=right,blockId=witness["blockId"],
            domBaseline=[witness["hyphenBaselinePt"],witness["rightBaselinePt"]],
            sourceBaseline=[s["hyphenOrigin"][1],s["rightOrigin"][1]],nativeBaseline=[n["hyphenOrigin"][1],n["rightOrigin"][1]],
            domRect=[witness["hyphenRect"],witness["rightRect"]],sourceRect=[s["hyphenRect"],s["rightRect"]],nativeRect=[n["hyphenRect"],n["rightRect"]]))
    corrected=" ".join(actual)
    # No partial dehyphenation, no other textual changes.
    return (corrected,proofs) if proofs and corrected==expected_text else (native_text,[])
