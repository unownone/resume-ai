import metrics from "./native-face-metrics.json" with {type:"json"};
import pinned from "../fonts/pinned.json" with {type:"json"};
import bundled from "../fonts/portable-bundled.json" with {type:"json"};
import {historicalPortableFamilies} from "../fonts/historical.ts";
import type {ResumeDesign,ResumeNode} from "../domain/types.ts";
import {richTextForNode} from "../domain/rich-text.ts";
import {resumeRowLeading,resumeRowMetrics} from "../domain/row-metrics.ts";
import type {NativeAuthoredFlow,NativeAuthoredRegions} from "../domain/flow-layout.ts";

type FaceMetric={sha256:string;em:number;ascent:number;descent:number;underlineDepth:number;glyphs:Record<string,[number,number,number]>};
const faces=metrics as unknown as Record<string,Record<string,FaceMetric>>;
const manifest:Record<string,readonly {sha256:string;style:string;weight:number}[]>={
 ...pinned,...Object.fromEntries(Object.entries(bundled).map(([family,value])=>[family,value.faces])),
 ...Object.fromEntries(Object.entries(historicalPortableFamilies).map(([family,value])=>[family,value.faces])),
};
export type NativeDisplayRow={text:string;family:string;sizePt:number;weight:400|700;italic:boolean;trackingPt?:number;underline?:boolean};
type NativeGeometry={ascent:number;descent:number;inkTop:number;inkDepth:number;width:number};
const finite=(x:unknown,lo:number,hi:number):x is number=>typeof x==="number"&&Number.isFinite(x)&&x>=lo&&x<=hi;

/** Use only the packaged, checksum-pinned static face's line and glyph metrics.
 * Word requests the corresponding installed face by family/style (it does not
 * force substitution or embed it). Current snapshot geometry is corroborated
 * during native release tests, not assumed to be identical on every computer. */
export function nativeDisplayGeometry(row:NativeDisplayRow):NativeGeometry|undefined{
 return getGeometry(row,false);
}
function getGeometry(row:NativeDisplayRow,body:boolean):NativeGeometry|undefined{
 if(!finite(row.sizePt,6,60)||![400,700].includes(row.weight)||typeof row.italic!=="boolean"||
    !row.text.trim()||row.text.length>(body?2048:160)||
    !(body?/^[ -~\u00a0-\u00ff\u2010-\u2027]+$/u:/^[ -~]+$/u).test(row.text)||
    !finite(row.trackingPt??0,-2,6))return;
 const style=row.italic?"italic":"normal",id=style+"-"+row.weight;
 const face=Object.hasOwn(faces,row.family)?faces[row.family][id]:undefined;
 const entry=Object.hasOwn(manifest,row.family)?manifest[row.family].find(f=>f.style===style&&f.weight===row.weight):undefined;
 if(!face||!entry||face.sha256!==entry.sha256||!finite(face.em,16,16384))return;
 let width=0,inkTop=0,inkDepth=0;
 for(const ch of row.text){
  const glyph=Object.hasOwn(face.glyphs,ch)?face.glyphs[ch]:undefined;
  if(!glyph)return;
  width+=glyph[0];inkTop=Math.max(inkTop,glyph[2]);inkDepth=Math.max(inkDepth,-glyph[1]);
 }
 const size=Math.round(row.sizePt*2)/2,scale=size/face.em;
 // Ignore negative kerning/tracking in a conservative upper width estimate.
 // A large spare-width guard also rejects potentially wrapping/substituted text.
 if(row.underline){if(!finite(face.underlineDepth,0,face.em))return;inkDepth=Math.max(inkDepth,face.underlineDepth);}
 return {ascent:face.ascent*scale,descent:face.descent*scale,
  inkTop:inkTop*scale,inkDepth:inkDepth*scale,width:width*scale+Math.max(0,row.trackingPt??0)*row.text.length};
}

/** Reconcile with the actual Word styled run projection: explicit single-face,
 * single-size leaf blocks only. Do not compact links, mixed marks, tabs,
 * divider-bearing sections, configured alternate emphasis fonts, or dates. */
export function nativeDisplayRow(node:ResumeNode,design:Partial<ResumeDesign>):NativeDisplayRow|undefined{
 const t=node.typography;
 if(node.hidden||node.children?.length||node.dates||node.trailingDetail||node.inlineAfter||
    node.dividerAfter||node.pageBreakBefore||node.listStyle||node.style?.layout||
    !["header","paragraph","subtitle"].includes(node.type)||
    !t?.font||!finite(t.size,6,60)||!(t.weight===400||t.weight===700)||!finite(t.lineHeight,1,3)||
    t.underline||t.strike||t.tabWidth!==undefined||(t.align??node.style?.align??design.align??"left")!=="left")return;
 const runs=richTextForNode(node);
 const italic=Boolean(t.italic);
 if(!runs.length||runs.some(run=>run.href||run.spacePt!==undefined||run.underline||run.strike||
   (run.sizePt!==undefined&&run.sizePt!==t.size)||(run.bold&&t.weight!==700)||
   (run.italic&&!italic)||(run.bold&&design.typography?.emphasisFont&&design.typography.emphasisFont!==t.font)))return;
 const tracking=t.letterSpacing??(node.type==="header"?-.035*t.size:undefined);
 return {text:runs.map(r=>r.text).join(""),family:t.font,sizePt:t.size,weight:t.weight,italic,trackingPt:tracking};
}

export type NativeDisplayProof={baseTopInsetMm:number;sourceFirstBaselinePt:number;sourceNextBaselinePt:number};

/** Convert two *already source-reviewed and digest-bound* one-line display
 * rows into legal OOXML relative auto line spacing. The caller must verify
 * the FirstDisplayBox token and effective nodes/geometry before invoking this.
 * No font scaling, exact/clipping line rules, positioning, text alteration,
 * negative paragraph margins, or arbitrary target-page fitting. */
export function reviewedNativeDisplayLeading(
 proof:NativeDisplayProof,first:NativeDisplayRow,next:NativeDisplayRow,
 availableWidthPt:number,nextBeforePt:number,
):{first:number;next:number}|undefined{
 if(!finite(proof.baseTopInsetMm,0,60)||!finite(proof.sourceFirstBaselinePt,0,300)||
    !finite(proof.sourceNextBaselinePt,0,300)||!finite(availableWidthPt,36,900)||
    !finite(nextBeforePt,0,80))return;
 const a=nativeDisplayGeometry(first),b=nativeDisplayGeometry(next);
 if(!a||!b||a.width>availableWidthPt*.8||b.width>availableWidthPt*.8||
    first.sizePt<18||first.weight!==700||next.sizePt>first.sizePt*.8)return;
 const top=Math.round(proof.baseTopInsetMm*1440/25.4)/20;
 const before=Math.round(nextBeforePt*20)/20;
 const line1=Math.round((proof.sourceFirstBaselinePt-top)/a.ascent*240);
 const line2=Math.round((proof.sourceNextBaselinePt-proof.sourceFirstBaselinePt-before-a.descent*line1/240)/b.ascent*240);
 // Restricted relative line heights; small reductions only on an already
 // reviewed single-line pair. Edits in Word may reflow and require adjusting
 // native line spacing; unsupported metrics fall back to natural leading.
 if(!finite(line1,132,264)||!finite(line2,132,264))return;
 const baseline1=top+a.ascent*line1/240;
 const baseline2=baseline1+a.descent*line1/240+before+b.ascent*line2/240;
 // The projected glyph envelopes must be safely inside the page and separated,
 // with spare room for native twip/renderer rounding of the reviewed snapshot.
 if(Math.abs(baseline1-proof.sourceFirstBaselinePt)>.25||
    Math.abs(baseline2-proof.sourceNextBaselinePt)>.25||
    baseline1-a.inkTop<top-.25||baseline2-b.inkTop-(baseline1+a.inkDepth)<1)return;
 return {first:line1,next:line2};
}

/** Match an explicitly requested normal physical body pitch on a known static
 * face, only when it is less than Word's native default leading but safely
 * greater than the current glyph envelope. Auto spacing remains relative and
 * native editable across naturally wrapped lines. No source line breaks,
 * character scaling or forced page fill. */
export function nativeBodyRelativeLeading(row:NativeDisplayRow,lineHeight:number):number|undefined{
 if(!finite(lineHeight,1.1,1.5)||row.sizePt>18)return;
 const geometry=getGeometry(row,true);if(!geometry)return;
 const natural=geometry.ascent+geometry.descent,target=row.sizePt*lineHeight;
 if(target>=natural-.15||target<geometry.inkTop+geometry.inkDepth+1)return;
 const value=Math.round(target/natural*240);
 if(!finite(value,192,240)||natural*value/240<geometry.inkTop+geometry.inkDepth+1)return;
 return value;
}

/** Reviewed section headings use the same physical browser line-box rule
 * as body text. Native Word's minimum line box otherwise expands every
 * homogeneous heading to the larger font ascender+descender and creates
 * repeated paragraph baseline drift. Preserve the reviewed relative pitch
 * through legal editable auto leading only with ample one-line width and a
 * complete pinned glyph envelope. No exact/clipping line rule. */
export function nativeHeadingRelativeLeading(row:NativeDisplayRow,lineHeight:number,availableWidthPt:number):number|undefined{
 if(row.weight!==700||row.italic||!finite(availableWidthPt,36,900)||!finite(row.sizePt,8,18)||!finite(lineHeight,1.1,1.5))return;
 const geometry=nativeDisplayGeometry(row);
 if(!geometry||geometry.width>availableWidthPt*.8)return;
 return nativeBodyRelativeLeading(row,lineHeight);
}

/** A reviewed source heading and first body predecessor already have
 * separate editable auto line rules. Preserve the independent baseline
 * interval by solving only their positive OOXML before spacing. */
export function nativeMixedEntryBefore(heading:ResumeNode,body:ResumeNode,sourcePitchPt:number,design:Partial<ResumeDesign>,availableWidthPt:number,bodyRatio:number):number|undefined{
 const h=heading.typography,b=body.typography;
 if(heading.type!=="section"||heading.children?.[0]?.id!==body.id||body.type!=="paragraph"||heading.dividerAfter||heading.hidden||body.hidden||heading.pageBreakBefore||body.pageBreakBefore||
    [heading,body].some(n=>n.dates||n.trailingDetail||n.inlineAfter||n.style||n.listStyle)||body.children?.length||
    !h?.font||h.font!==b?.font||!Object.hasOwn(historicalPortableFamilies,h.font)||h.weight!==700||b.weight!==400||
    !finite(h.size,8,18)||!finite(b.size,6,18)||!finite(b.spaceBefore,.25,80)||!finite(b.lineHeight,1.1,1.5)||!finite(sourcePitchPt,6,60)||
    [h,b].some(t=>t.italic||t.underline||t.strike||t.tabWidth||(t.letterSpacing??0)!==0||(t.align??design.align??"left")!=="left"))return;
 const valid=(n:ResumeNode,size:number,weight:number)=>{const runs=richTextForNode(n);return runs.length&&runs.map(r=>r.text).join("")===n.text&&runs.every(r=>!r.href&&!r.underline&&!r.strike&&!r.italic&&r.spacePt===undefined&&(r.sizePt===undefined||r.sizePt===size)&&(!r.bold||weight===700&&(!design.typography?.emphasisFont||design.typography.emphasisFont===h.font)));};
 if(!valid(heading,h.size,700)||!valid(body,b.size,400))return;
 const hr={text:heading.text,family:h.font,sizePt:h.size,weight:700 as const,italic:false,trackingPt:0};
 const br={text:body.text,family:b.font,sizePt:b.size,weight:400 as const,italic:false,trackingPt:0};
 const a=getGeometry(hr,false),c=getGeometry(br,true),line=nativeHeadingRelativeLeading(hr,h.lineHeight??resumeRowLeading("section"),availableWidthPt);
 if(!a||!c||line===undefined||nativeBodyRelativeLeading(br,b.lineHeight)!==bodyRatio)return;
 const intrinsic=a.descent*line/240+c.ascent*bodyRatio/240;
 const corrected=Math.round((sourcePitchPt-intrinsic)*20)/20,original=Math.round(b.spaceBefore*20)/20;
 if(!finite(corrected,.25,80)||Math.abs(corrected-original)>1.5||Math.abs(intrinsic+corrected-sourcePitchPt)>.0250001||
    Math.abs(intrinsic+corrected-sourcePitchPt)>=Math.abs(intrinsic+original-sourcePitchPt)-1e-7||
    sourcePitchPt<a.inkDepth+c.inkTop+.25)return;
 return corrected;
}

/** A source-proven mixed paragraph may share a physical baseline rhythm
 * with the independently verified preceding body line. Unlike an arbitrary
 * per-row minimum, native relative auto line height does not clip glyphs.
 * Require separation from BOTH actual adjacent native ink envelopes. */
export function nativeMixedAdjacentLeading(previous:ResumeNode,mixed:ResumeNode,following:ResumeNode,proof:{sourcePreviousPitchPt:number;sourceNextPitchPt:number},design:Partial<ResumeDesign>):number|undefined{
 const a=previous.typography,b=mixed.typography,c=following.typography;
 if(!a?.font||!b?.font||!Object.hasOwn(historicalPortableFamilies,b.font)||a.font!==b.font||c?.font!==b.font||
 !(a.weight===400||a.weight===700)||!(b.weight===400||b.weight===700)||!(c.weight===400||c.weight===700)||
 !finite(a.size,6,18)||!finite(b.size,6,18)||!finite(c.size,6,24)||!finite(a.lineHeight,1.1,1.5)||
 b.lineHeight!==1||b.spaceBefore!==0||!finite(c.spaceBefore,0,80)||a.underline||a.strike||b.underline||b.strike||c.underline||c.strike||
 (a.letterSpacing??0)!==0||(b.letterSpacing??0)!==0||previous.dates||mixed.dates||mixed.trailingDetail||mixed.inlineAfter||mixed.dividerAfter||
 !finite(proof.sourcePreviousPitchPt,6,24)||!finite(proof.sourceNextPitchPt,6,80))return;
 const ar=richTextForNode(previous),br=richTextForNode(mixed),cr=richTextForNode(following);
 if(ar.some(r=>r.href||r.spacePt!==undefined||r.underline||r.strike||r.sizePt!==undefined&&r.sizePt!==a.size||r.bold&&a.weight!==700||r.italic&&!a.italic))return;
 const prior:NativeDisplayRow={text:ar.map(r=>r.text).join(""),family:a.font,sizePt:a.size,weight:a.weight,italic:Boolean(a.italic)};
 const prevGeometry=getGeometry(prior,true),prevLeading=nativeBodyRelativeLeading(prior,a.lineHeight);
 if(!prevGeometry||prevLeading===undefined)return;
 const geometry=(runs:readonly ReturnType<typeof richTextForNode>[number][],t:NonNullable<ResumeNode["typography"]>)=>{
  const out:NativeGeometry[]=[];
  for(const r of runs){if(!r.text.trim())continue;if(r.href||r.spacePt!==undefined||r.underline||r.strike||r.bold&&design.typography?.emphasisFont&&design.typography.emphasisFont!==t.font)return;
   const size=r.sizePt??t.size,weight=r.bold?700:t.weight;
   if(!finite(size,6,24)||!(weight===400||weight===700))return;
   const g=getGeometry({text:r.text,family:t.font!,sizePt:size,weight,italic:Boolean(r.italic||t.italic),trackingPt:t.letterSpacing},true);
   if(!g)return;out.push(g);
  }return out.length?out:undefined;
 };
 const current=geometry(br,b),next=geometry(cr,c);
 if(!current||!next||new Set(br.filter(r=>r.text.trim()).map(r=>r.sizePt??b.size)).size<2)return;
 if(following.dates?.trim()){
  const date=design.typography?.date;if(date?.font!==b.font||!finite(date.size,6,24)||!date.italic)return;
  const g=getGeometry({text:following.dates,family:date.font,sizePt:date.size,weight:400,italic:true},true);if(!g)return;next.push(g);
 }
 const ascent=Math.max(...current.map(g=>g.ascent)),descent=Math.max(...current.map(g=>g.descent)),
  inkTop=Math.max(...current.map(g=>g.inkTop)),inkDepth=Math.max(...current.map(g=>g.inkDepth)),
  nextInk=Math.max(...next.map(g=>g.inkTop));
 const value=Math.round((proof.sourcePreviousPitchPt-prevGeometry.descent*prevLeading/240)/ascent*240);
 if(!finite(value,132,264))return;
 const predicted=prevGeometry.descent*prevLeading/240+ascent*value/240;
 // A relative native rule has no clipping boundary; source-proven adjacent
 // glyphs must nevertheless remain physically separated. The following
 // authored positive gap independently provides room even if native
 // following line metrics differ.
 if(Math.abs(predicted-proof.sourcePreviousPitchPt)>.1||predicted-prevGeometry.inkDepth-inkTop<.25||
  proof.sourceNextPitchPt-inkDepth-nextInk<.25||c.spaceBefore<inkDepth+nextInk+.25||
  (ascent+descent)*value/240<Math.max(inkTop,inkDepth))return;
 return value;
}

/** Preserve an exact reviewed mixed-to-dated-role baseline interval. The
 * current mixed native auto ratio has already passed both adjacent ink
 * envelope guards. Solve only positive spacing before the actual following
 * role using the largest independently pinned mixed run descent. */
export function nativeMixedExitBefore(mixed:ResumeNode,following:ResumeNode,sourcePitchPt:number,design:Partial<ResumeDesign>,mixedRatio:number,auto:number|undefined,line:number|undefined,availableWidthPt:number,currentBeforePt:number):number|undefined{
 const t=mixed.typography;
 if(!t?.font||!Object.hasOwn(historicalPortableFamilies,t.font)||t.lineHeight!==1||t.spaceBefore!==0||mixed.type!=="paragraph"||mixed.children?.length||
    mixed.hidden||mixed.dates||mixed.dividerAfter||mixed.inlineAfter||mixed.trailingDetail||mixed.style||mixed.listStyle||mixed.pageBreakBefore||
    !finite(mixedRatio,132,264)||!finite(t.size,6,24)||!(t.weight===400||t.weight===700)||t.underline||t.strike||t.tabWidth!==undefined||(t.letterSpacing??0)!==0||
    following.type!=="role"||!following.dates||following.pageBreakBefore||following.dividerAfter||following.typography?.font!==t.font||following.typography.weight!==700)return;
 const raw=richTextForNode(mixed);if(raw.map(r=>r.text).join("")!==mixed.text||new Set(raw.filter(r=>r.text.trim()).map(r=>r.sizePt??t.size)).size<2||
    raw.some(r=>r.href||r.spacePt!==undefined||r.underline||r.strike||r.bold&&design.typography?.emphasisFont&&design.typography.emphasisFont!==t.font))return;
 const gs=raw.filter(r=>r.text.trim()).map(r=>getGeometry({text:r.text,family:t.font!,sizePt:r.sizePt??t.size!,weight:r.bold?700:t.weight as 400|700,italic:!!(r.italic||t.italic),trackingPt:0},true));
 if(!gs.length||gs.some(g=>!g))return;
 const geometries=gs as NativeGeometry[],max=(k:keyof NativeGeometry)=>Math.max(...geometries.map(g=>g[k]));
 const previous:NativeAdjacentGeometry={id:mixed.id,above:max("ascent")*mixedRatio/240,below:max("descent")*mixedRatio/240,inkTop:max("inkTop"),inkDepth:max("inkDepth"),border:0};
 const next=nativeAdjacentGeometry(following,design,auto,line,false,availableWidthPt);
 // Relative auto has no clipping box; the existing mixed lead proof
 // already established adjacent ink safety. The exit proof independently
 // rechecks actual max ink envelopes against the positive source pitch.
 if(!next)return;
 return nativePdfAdjacentBefore(previous,next,sourcePitchPt,currentBeforePt);
}

/** Native-only third row after a proven display pair. Native auto-height
 * ascender projection is reliable only up to 100% (240 units); additional
 * independently source-proven baseline pitch belongs to a legal positive
 * paragraph gap, not a taller first-line ascender. */
export function reviewedNativeThirdLeading(
 proof:{sourceNextBaselinePt:number;third:{sourceBaselinePt:number;sourceFollowingBaselinePt:number}},
 previous:NativeDisplayRow,third:ResumeNode,following:ResumeNode,design:Partial<ResumeDesign>,previousRatio:number,availableWidthPt:number,
):{line:number;beforePt:number}|undefined{
 const t=third.typography,n=following.typography;
 if(!t?.font||!n?.font||t.font!==previous.family||n.font!==t.font||
 !(t.weight===400||t.weight===700)||!(n.weight===400||n.weight===700)||
 !finite(t.size,6,24)||!finite(n.size,6,24)||!finite(t.spaceBefore,0,12)||
 !finite(previousRatio,132,240)||!finite(availableWidthPt,36,900)||t.underline||t.strike||n.underline||n.strike||
 (t.letterSpacing??0)!==0||(n.letterSpacing??0)!==0||t.tabWidth!==undefined||n.tabWidth!==undefined||
 third.hidden||third.children?.length||third.dates||third.trailingDetail||third.inlineAfter||third.dividerAfter||
 following.hidden||following.dates||following.trailingDetail||following.inlineAfter||
 !["paragraph","contact","subtitle"].includes(third.type)||!["paragraph","section"].includes(following.type))return;
 const runs=richTextForNode(third),nextRuns=richTextForNode(following);
 if(!runs.length||!nextRuns.length||runs.map(r=>r.text).join("")!==third.text||nextRuns.map(r=>r.text).join("")!==following.text||
 runs.some(r=>r.underline||r.strike||r.sizePt!==undefined||r.bold&&t.weight!==700||r.italic&&!t.italic||r.href&&design.typography?.underlineLinks!==false||r.spacePt!==undefined&&(r.text!==" "||!finite(r.spacePt,1,16)))||
 nextRuns.some(r=>r.href||r.underline||r.strike||r.sizePt!==undefined||r.spacePt!==undefined||r.bold&&n.weight!==700||r.italic&&!n.italic))return;
 const prior=nativeDisplayGeometry(previous),current=nativeDisplayGeometry({text:third.text,family:t.font,sizePt:t.size,weight:t.weight,italic:!!t.italic}),
 next=nativeDisplayGeometry({text:following.text,family:n.font,sizePt:n.size,weight:n.weight,italic:!!n.italic});
 if(!prior||!current||!next||current.width+runs.reduce((sum,r)=>sum+(r.spacePt??0),0)>availableWidthPt*.8||next.width>availableWidthPt*.8)return;
 const pitch=proof.third.sourceBaselinePt-proof.sourceNextBaselinePt,followingPitch=proof.third.sourceFollowingBaselinePt-proof.third.sourceBaselinePt;
 if(!finite(pitch,6,36)||!finite(followingPitch,6,48)||pitch<prior.inkDepth+current.inkTop+1||followingPitch<current.inkDepth+next.inkTop+1)return;
 const priorDepth=prior.descent*previousRatio/240,requestedBefore=Math.round(t.spaceBefore*20)/20;
 const line=Math.min(240,Math.round((pitch-priorDepth-requestedBefore)/current.ascent*240));
 if(!finite(line,192,240))return;
 const beforePt=Math.round((pitch-priorDepth-current.ascent*line/240)*20)/20;
 if(!finite(beforePt,0,12)||Math.abs(beforePt-requestedBefore)>2||
 Math.abs(priorDepth+beforePt+current.ascent*line/240-pitch)>.1||
 current.ascent*line/240<current.inkTop||current.descent*line/240<current.inkDepth)return;
 return {line,beforePt};
}

/** A reviewed inline semantic heading ends an otherwise homogeneous source
 * paragraph. Use its explicit body pitch as native proportional leading only
 * when both pinned face envelopes remain nonoverlapping. Native Word remains
 * free to enlarge or wrap the final mixed line; never impose exact height. */
export function nativeInlineHeadingRelativeLeading(body:NativeDisplayRow,heading:NativeDisplayRow,lineHeight:number,availableWidthPt:number):number|undefined{
 if(body.italic||heading.italic||body.weight!==400||heading.weight!==700||heading.sizePt<body.sizePt||
    !finite(heading.sizePt,8,18)||!finite(availableWidthPt,36,900))return;
 const a=getGeometry(body,true),b=nativeDisplayGeometry(heading),value=nativeBodyRelativeLeading(body,lineHeight);
 if(!a||!b||value===undefined||b.width>availableWidthPt*.8)return;
 const fraction=value/240,natural=Math.max(a.ascent,b.ascent)+Math.max(a.descent,b.descent),
  inkTop=Math.max(a.inkTop,b.inkTop),inkDepth=Math.max(a.inkDepth,b.inkDepth);
 if(natural*fraction<inkTop+inkDepth+1||body.sizePt*lineHeight<a.inkDepth+inkTop+.25)return;
 return value;
}

/** Preserve cumulative literal source interval from the first body line
 * through the immediately following dated role. The mixed line is still
 * native auto-height and can grow on edit; only the already-authored
 * positive next gap may absorb independently modeled native extra ascent.
 * No target raster, remembered glyph positions, or forced line breaks. */
export function nativeAuthoredRightExitBefore(body:ResumeNode,heading:ResumeNode,role:ResumeNode,proof:{bodyLines:number;sourcePitchPt:number},
 design:Partial<ResumeDesign>,bodyRatio:number,roleAuto:number|undefined,roleLine:number|undefined,availableWidthPt:number,currentBefore:number):number|undefined{
 const b=body.typography,h=heading.typography;
 if(body.type!=="paragraph"||heading.type!=="section"||heading.inlineAfter!==body.id||!heading.dividerAfter||body.dividerAfter||body.children?.length||
    !b?.font||!h?.font||!Object.hasOwn(historicalPortableFamilies,b.font)||h.font!==b.font||b.weight!==400||h.weight!==700||b.italic||h.italic||
    !finite(b.size,6,24)||!finite(h.size,8,18)||h.size<=b.size||!finite(b.lineHeight,1.1,1.5)||!finite(bodyRatio,192,240)||
    !Number.isInteger(proof.bodyLines)||!finite(proof.bodyLines,3,8)||!finite(proof.sourcePitchPt,6,48)||!finite(currentBefore,.25,24)||
    role.type!=="role"||!role.dates||role.typography?.font!==b.font||role.typography.size!==b.size||role.typography.weight!==700||role.dividerAfter||role.pageBreakBefore)return;
 const bodyRow={text:body.text,family:b.font,sizePt:b.size,weight:400 as const,italic:false,trackingPt:0},headingRow={text:heading.text,family:h.font,sizePt:h.size,weight:700 as const,italic:false,trackingPt:0};
 if(nativeInlineHeadingRelativeLeading(bodyRow,headingRow,b.lineHeight,availableWidthPt)!==bodyRatio)return;
 const bg=getGeometry(bodyRow,true),hg=getGeometry(headingRow,true),next=nativeAdjacentGeometry(role,design,roleAuto,roleLine,false,availableWidthPt);
 if(!bg||!hg||!next)return;
 const fraction=bodyRatio/240,bodyPitch=(bg.ascent+bg.descent)*fraction,sourceBodyPitch=b.size*b.lineHeight,
       extraAscent=(Math.max(bg.ascent,hg.ascent)-bg.ascent)*fraction,depth=Math.max(bg.descent,hg.descent)*fraction,
       borderGap=heading.dividerAfter.gapPt,borderWidth=heading.dividerAfter.widthPt,
       inkDepth=Math.max(bg.inkDepth,hg.inkDepth);
 if(!finite(borderGap,0,24)||!finite(borderWidth,.25,3)||!finite(extraAscent,.1,3)||Math.abs(bodyPitch-sourceBodyPitch)>.15||
    depth<inkDepth-.05||proof.sourcePitchPt<inkDepth+next.inkTop+1)return;
 const border=Math.round(borderGap)+Math.round(borderWidth*8)/8;
 const base=(proof.bodyLines-1)*(bodyPitch-sourceBodyPitch)+extraAscent+depth+border+next.above;
 const desired=proof.sourcePitchPt-base,rounded=Math.round(desired*20)/20;
 if(!finite(rounded,.25,24)||rounded>=currentBefore||currentBefore-rounded>2||Math.abs(base+rounded-proof.sourcePitchPt)>.0250001||
    depth+border+next.above+rounded<inkDepth+next.inkTop+1)return;
 return rounded;
}

/** Verify the chosen packaged face and literal glyphs for an editable row;
 * border rounding compensation moves a whole paragraph, not its glyphs. */
export function nativeVerifiedStaticRow(row:NativeDisplayRow):boolean{
 return !!getGeometry(row,true);
}

/** Word's native paragraph border has integer point distance, while the
 * immediately following editable paragraph has twentieth-point before
 * spacing. Preserve their independently reviewed combined physical interval
 * across the two native quantizations. Never change a border or line height,
 * invent a gap, or make the following authored positive gap nonpositive. */
export function nativeBorderAdjacentBefore(sourceBorderGapPt:number,sourceBeforePt:number):number|undefined{
 if(!finite(sourceBorderGapPt,.25,24)||!finite(sourceBeforePt,.25,80))return;
 const roundedBorder=Math.round(sourceBorderGapPt),sourceTotal=sourceBorderGapPt+sourceBeforePt,
   originalBefore=Math.round(sourceBeforePt*20)/20,targetBefore=sourceTotal-roundedBorder;
 if(!finite(targetBefore,.25,80))return;
 const corrected=Math.round(targetBefore*20)/20;
 if(corrected<.25||corrected>80||Math.abs(roundedBorder+corrected-sourceTotal)>.0250001||
    Math.abs(roundedBorder+corrected-sourceTotal)>=Math.abs(roundedBorder+originalBefore-sourceTotal)-1e-7)return;
 return corrected;
}

/** All-or-nothing authored native flow. Source pitch is relative to the
 * preceding real last line, never a forced absolute position or a page-fit
 * objective. Exact pinned static glyph boxes and source-authored physical
 * line pitch establish the legal editable line ratios and before gaps. */
export function reviewedNativeAuthoredFlow(
 witness:NativeAuthoredFlow,children:readonly ResumeNode[],design:Partial<ResumeDesign>,first:NativeDisplayRow,next:NativeDisplayRow,ratios:{first:number;next:number},availableWidthPt:number,historicalEmbedded=false,
):Map<string,{line:number;beforePt:number}>|undefined{
 if(!finite(availableWidthPt,36,900)||!finite(ratios.first,132,240)||!finite(ratios.next,132,240)||design.layout||
 !design.flowPlan||design.flowPlan.length!==1||design.flowPlan[0].mode!=="single")return;
 const initial=getGeometry(next,false);if(!initial)return;
 return authoredRows(witness,children,design,{geometry:initial,line:ratios.next,border:0},2,availableWidthPt,historicalEmbedded,true);
}
export function reviewedNativeAuthoredRegion(group:NativeAuthoredRegions["groups"][number],children:readonly ResumeNode[],design:Partial<ResumeDesign>,availableWidthPt:number,historicalEmbedded=false){
 const anchor=children[0],t=anchor?.typography,d=anchor?.dividerAfter;
 if(!historicalEmbedded||!anchor||anchor.id!==group.anchorId||anchor.type!=="section"||!d||!t?.font||!Object.hasOwn(historicalPortableFamilies,t.font)||!finite(t.size,8,18)||t.weight!==700||t.italic||t.underline||t.strike||t.letterSpacing!==0||
    richTextForNode(anchor).some(r=>r.href||r.underline||r.strike||r.italic||r.sizePt!==undefined&&r.sizePt!==t.size)||!finite(d.widthPt,.25,3)||!finite(d.gapPt,0,24))return;
 const row:NativeDisplayRow={text:anchor.text,family:t.font,sizePt:t.size,weight:700,italic:false,trackingPt:0};
 const geometry=getGeometry(row,false),line=nativeHeadingRelativeLeading(row,t.lineHeight??resumeRowLeading("section"),availableWidthPt);
 if(!geometry||line===undefined)return;
 // The solver's final one-baseline sample is not a source or editor
 // line count. There is no internal-pitch term at this open endpoint.
 const entry=group.terminalEntry;
 const rows=entry?[...group.rows,{...entry,lineCount:1}]:group.rows;
 return authoredRows({basis:"literal-tex-flow",rows},children,design,{geometry,line,border:Math.round(d.widthPt*8)/8+Math.round(d.gapPt)},1,availableWidthPt,historicalEmbedded,false,true,group.region!=="left"&&(!!entry||!!group.terminalMarked&&group.rows.at(-1)===group.terminalMarked.row&&group.terminalMarked.row.basis==="literal-section-exit"));
}
type AuthoredNativeRow={id:string;geometry:NativeGeometry;line:number;border:number;beforePt:number;originalBefore:number;sourcePitchPt:number;internalPitchPt?:number;lineCount:number};
type AuthoredNativePrior=Pick<AuthoredNativeRow,"geometry"|"line"|"border">;
const roundTwip=(points:number)=>Math.round(points*20)/20;
const nativeTwipBox=(g:NativeGeometry,ratio:number)=>({above:roundTwip(g.ascent*ratio/240),below:roundTwip(g.descent*ratio/240)});

/** Explicit authored source regions independently record the actual editor
 * line counts and literal local baseline intervals. Model the native twip
 * line-box and gap rounding instead of accumulating the same signed rounding
 * error on every line. Choose only the floor/ceil of the existing physical
 * pitch ratio, preserve ordinary positive gaps and safe glyph envelopes,
 * and keep nominal output unless both cumulative error bounds improve.
 * No absolute position, native raster input, forced wrap or output fitting. */
function balancedAuthoredNativeRegion(initial:AuthoredNativePrior,rows:readonly AuthoredNativeRow[]):Map<string,{line:number;beforePt:number}>|undefined{
 if(rows.length<2||!rows.some(r=>r.lineCount>1))return;
 const out=new Map<string,{line:number;beforePt:number}>();
 let prior=initial,nominalPrior=initial,error=0,nominalError=0,maxError=0,nominalMax=0,changed=false;
 for(const r of rows){
  const previous=nativeTwipBox(prior.geometry,prior.line),nominalPrevious=nativeTwipBox(nominalPrior.geometry,nominalPrior.line),nominal=nativeTwipBox(r.geometry,r.line);
  const sourcePitch=r.sourcePitchPt,internalPitch=r.internalPitchPt??0,lines=r.lineCount-1;
  const nominalEntry=nominalError+nominalPrevious.below+nominalPrior.border+nominal.above+r.beforePt-sourcePitch;
  nominalError=nominalEntry+lines*(nominal.above+nominal.below-internalPitch);
  nominalMax=Math.max(nominalMax,Math.abs(nominalEntry),Math.abs(nominalError));
  const ideal=internalPitch?internalPitch/(r.geometry.ascent+r.geometry.descent)*240:r.line;
  const candidates=[...new Set([Math.floor(ideal),Math.ceil(ideal)])].flatMap(line=>{
   if(!finite(line,192,240)||Math.abs(line-r.line)>1)return [];
   const {above,below}=nativeTwipBox(r.geometry,line);
   if(above<r.geometry.inkTop-.05||below<r.geometry.inkDepth-.05||
      r.geometry.ascent*line/240<r.geometry.inkTop-.05||r.geometry.descent*line/240<r.geometry.inkDepth-.05)return [];
   const beforePt=roundTwip(sourcePitch-previous.below-prior.border-above);
   if(!finite(beforePt,0,12)||r.originalBefore>0&&beforePt===0||Math.abs(beforePt-r.originalBefore)>2||
      Math.abs(beforePt-r.beforePt)>.1000001||Math.abs(previous.below+prior.border+above+beforePt-sourcePitch)>.0250001)return [];
   const entry=error+previous.below+prior.border+above+beforePt-sourcePitch,end=entry+lines*(above+below-internalPitch);
   return [{line,beforePt,entry,end}];
  });
  candidates.sort((a,b)=>Math.abs(a.end)-Math.abs(b.end)||Math.abs(a.line-r.line)-Math.abs(b.line-r.line)||a.line-b.line);
  const selected=candidates[0];if(!selected)return;
  out.set(r.id,{line:selected.line,beforePt:selected.beforePt});changed||=selected.line!==r.line||selected.beforePt!==r.beforePt;
  error=selected.end;maxError=Math.max(maxError,Math.abs(selected.entry),Math.abs(error));
  prior={geometry:r.geometry,line:selected.line,border:r.border};nominalPrior={geometry:r.geometry,line:r.line,border:r.border};
 }
 return changed&&Math.abs(error)<=Math.abs(nominalError)+1e-7&&maxError<nominalMax-1e-7?out:undefined;
}
/** A second receiver can represent relative paragraph leading in integral
 * percentages, after converting its underlying twip unit to hundredths of a
 * millimetre. Bound that independent legal quantization as well as continuous
 * and native twip boxes; no renderer's output or raster enters the objective.
 * Only use this on a separately reviewed terminal interval: either a
 * complete marked model or a literal first-baseline-only endpoint. An
 * unreviewed successor keeps ordinary balanced spacing.
 * Bounded beam search; abandon any candidate which increases either original
 * model peak or final error by more than one native twip. */
function receiverBoundedRegion(initial:AuthoredNativePrior,rows:readonly AuthoredNativeRow[],baseline:Map<string,{line:number;beforePt:number}>):Map<string,{line:number;beforePt:number}>|undefined{
 if(rows.length<2||rows.length>64||!rows.some(r=>r.lineCount>1))return;
 const continuous=(g:NativeGeometry,line:number)=>({above:g.ascent*line/240,below:g.descent*line/240});
 const receiver=(g:NativeGeometry,line:number)=>{
  const percent=Math.round(Math.round(line*127/72)*100/Math.round(240*127/72));
  return {above:roundTwip(g.ascent*percent/100),below:roundTwip(g.descent*percent/100)};
 };
 const models=[continuous,nativeTwipBox,receiver];
 const interval=(prior:AuthoredNativePrior,r:AuthoredNativeRow,line:number,beforePt:number,model:typeof continuous)=>{
  const p=model(prior.geometry,prior.line),n=model(r.geometry,line);
  return {entry:p.below+prior.border+n.above+beforePt-r.sourcePitchPt,internal:(r.lineCount-1)*(n.above+n.below-(r.internalPitchPt??0))};
 };
 type Choice={line:number;beforePt:number};
 type State={prior:AuthoredNativePrior;errors:number[];peaks:number[];choices:Choice[]};
 const initialState:State={prior:initial,errors:[0,0,0],peaks:[0,0,0],choices:[]};
 function extend(s:State,r:AuthoredNativeRow,c:Choice):State{
  const ds=models.map(m=>interval(s.prior,r,c.line,c.beforePt,m));
  const entry=ds.map((d,i)=>s.errors[i]+d.entry),errors=entry.map((x,i)=>x+ds[i].internal);
  return {prior:{geometry:r.geometry,line:c.line,border:r.border},errors,peaks:entry.map((v,i)=>Math.max(s.peaks[i],Math.abs(v),Math.abs(errors[i]))),choices:[...s.choices,c]};
 }
 let reference=initialState;
 for(const row of rows){const b=baseline.get(row.id);if(!b)return;reference=extend(reference,row,b);}
 let states=[initialState];
 for(const r of rows){
  const ideal=r.internalPitchPt?r.internalPitchPt/(r.geometry.ascent+r.geometry.descent)*240:r.line;
  const next:State[]=[];
  for(const state of states)for(const line of new Set([Math.floor(ideal),Math.ceil(ideal)])){
   if(!finite(line,192,240)||Math.abs(line-r.line)>1||models.some(m=>{const b=m(r.geometry,line);return b.above<r.geometry.inkTop-.05||b.below<r.geometry.inkDepth-.05;}))continue;
   const gaps=models.slice(0,2).map(m=>-interval(state.prior,r,line,0,m).entry);
   // The exact source interval, not a target rendering, supplies legal gaps.
   for(const beforePt of new Set(gaps.map(roundTwip))){
    if(!finite(beforePt,0,12)||r.originalBefore>0&&beforePt===0||Math.abs(beforePt-r.originalBefore)>2||Math.abs(beforePt-r.beforePt)>.1000001)continue;
    if(models.slice(0,2).some(m=>Math.abs(interval(state.prior,r,line,beforePt,m).entry)>.0500001))continue;
    const n=extend(state,r,{line,beforePt});
    if(n.peaks.some((p,i)=>p>reference.peaks[i]+(i===2?0:.0500001)+1e-7))continue;
    next.push(n);
   }
  }
  // The search is bounded and deterministic. Preserve representatives of
  // distinct signed errors and last ratio to avoid a greedy terminal drift.
  next.sort((a,b)=>a.peaks[2]-b.peaks[2]||Math.abs(a.errors[2])-Math.abs(b.errors[2])||Math.max(...a.peaks.slice(0,2))-Math.max(...b.peaks.slice(0,2)));
  const distinct=new Set<string>();states=[];
  for(const n of next){const key=[n.prior.line,...n.errors.map(x=>Math.round(x*10000)),...n.peaks.map(x=>Math.round(x*10000))].join(':');if(distinct.has(key))continue;distinct.add(key);states.push(n);if(states.length>=256)break;}
  if(!states.length)return;
 }
 const candidates=states.filter(n=>n.peaks[2]<reference.peaks[2]-1e-7&&Math.abs(n.errors[2])<=Math.abs(reference.errors[2])+1e-7&&n.errors.slice(0,2).every((e,i)=>Math.abs(e)<=Math.abs(reference.errors[i])+.0500001));
 candidates.sort((a,b)=>a.peaks[2]-b.peaks[2]||Math.abs(a.errors[2])-Math.abs(b.errors[2])||Math.max(...a.peaks.slice(0,2))-Math.max(...b.peaks.slice(0,2)));
 const best=candidates[0];if(!best)return;
 return new Map(rows.map((r,i)=>[r.id,best.choices[i]]));
}
function authoredRows(witness:NativeAuthoredFlow,children:readonly ResumeNode[],design:Partial<ResumeDesign>,initial:AuthoredNativePrior,offset:number,availableWidthPt:number,historicalEmbedded:boolean,complete:boolean,balance=false,receiver=false){
 const listParents=new Map<string,ResumeNode>();
 const flatten=(ns:readonly ResumeNode[],parent?:ResumeNode):ResumeNode[]=>ns.flatMap(n=>{if(n.hidden)return [];if(parent?.type==="list")listParents.set(n.id,parent);return n.type==="list"&&!n.text.trim()?flatten(n.children??[],n):[n,...flatten(n.children??[],n)];});
 const nodes=flatten(children);if(nodes.length<witness.rows.length+offset||complete&&nodes.length!==witness.rows.length+offset)return;
 let previous=initial;const out=new Map<string,{line:number;beforePt:number}>(),model:AuthoredNativeRow[]=[];
 for(const [i,source] of witness.rows.entries()){
  const node=nodes[i+offset],t=node?.typography;
  if(!node||node.id!==source.blockId||!t?.font||Object.hasOwn(historicalPortableFamilies,t.font)&&!historicalEmbedded||!finite(t.size,6,24)||!(t.weight===400||t.weight===700)||t.strike||t.underline||t.tabWidth!==undefined||(t.letterSpacing??0)!==0||
    node.hidden||node.inlineAfter||node.trailingDetail||node.style||!["paragraph","section","role","bullet"].includes(node.type))return;
  const runs=richTextForNode(node),geometries:NativeGeometry[]=[];
  if(!runs.length||runs.map(r=>r.text).join("")!==node.text||runs.some(r=>r.strike||r.sizePt!==undefined&&r.sizePt!==t.size||r.spacePt!==undefined&&(r.text!==" "||!finite(r.spacePt,1,16))||
    r.bold&&design.typography?.emphasisFont&&design.typography.emphasisFont!==t.font||r.href&&design.typography?.underlineLinks!==false))return;
  for(const r of runs){
   if(!r.text.trim())continue;
   const g=getGeometry({text:r.text,family:t.font,sizePt:t.size,weight:r.bold?700:t.weight,italic:!!(r.italic||t.italic),underline:r.underline},true);
   if(!g)return;geometries.push(g);
  }
  if(node.type==="role"){
   const date=design.typography?.date;if(!node.dates||!date?.font||date.font!==t.font||date.size!==t.size||!date.italic||source.lineCount!==1)return;
   const g=getGeometry({text:node.dates,family:date.font,sizePt:date.size,weight:400,italic:true},true);if(!g)return;geometries.push(g);
  }else if(node.dates)return;
  if(node.type==="bullet"){const l=listParents.get(node.id);if(l?.listStyle?.marker!=="bullet"||!finite(l.listStyle.indent,.3,8)||!finite(l.listStyle.markerInset,0,30)||node.listStyle)return;
   const g=getGeometry({text:"•",family:t.font,sizePt:t.size,weight:400,italic:false},true);if(!g)return;geometries.push(g);
  }
  if(!geometries.length||geometries.some(g=>Math.abs(g.ascent-geometries[0].ascent)>.02||Math.abs(g.descent-geometries[0].descent)>.02))return;
  const geometry:NativeGeometry={ascent:geometries[0].ascent,descent:geometries[0].descent,inkTop:Math.max(...geometries.map(g=>g.inkTop)),inkDepth:Math.max(...geometries.map(g=>g.inkDepth)),width:geometries.reduce((sum,g)=>sum+g.width,0)+runs.reduce((sum,r)=>sum+(r.spacePt??0),0)};
  let line:number|undefined;
  if(node.type==="section"){
   if(source.sourceLineHeight!==undefined||source.lineCount!==1||!node.dividerAfter||runs.some(r=>r.href||r.underline||r.italic)||t.italic||t.weight!==700)return;
   line=nativeHeadingRelativeLeading({text:node.text,family:t.font,sizePt:t.size,weight:700,italic:false,trackingPt:0},t.lineHeight??resumeRowLeading("section"),availableWidthPt);
  }else{
   if(source.sourceLineHeight!==t.lineHeight||!finite(source.sourceLineHeight,1.1,1.5))return;
   line=Math.round(t.size*source.sourceLineHeight/(geometry.ascent+geometry.descent)*240);
  }
  if(!finite(line,192,240)||geometry.ascent*line/240<geometry.inkTop-.05||geometry.descent*line/240<geometry.inkDepth-.05||
     ((node.type==="role"||node.type==="section")&&geometry.width>availableWidthPt*.8))return;
  let border=0;
  if(node.dividerAfter){
   const d=node.dividerAfter;if(node.type!=="section"||!finite(d.widthPt,.25,3)||!finite(d.gapPt,0,24)||!/^#[a-f0-9]{6}$/i.test(d.color))return;
   border=Math.round(d.widthPt*8)/8+Math.round(d.gapPt);
  }
  const pitch=source.sourcePitchPt;
  if(!finite(pitch,6,48)||pitch<previous.geometry.inkDepth+geometry.inkTop+1)return;
  const beforePt=Math.round((pitch-previous.geometry.descent*previous.line/240-geometry.ascent*line/240-previous.border)*20)/20;
  const original=t.spaceBefore??(node.type==="bullet"?listParents.get(node.id)?.listStyle?.gap:undefined)??(resumeRowMetrics[node.type]??resumeRowMetrics.paragraph)[1]*(design.gap??7);
  if(!finite(beforePt,0,12)||!finite(original,0,80)||Math.abs(beforePt-original)>2||
    Math.abs(previous.geometry.descent*previous.line/240+geometry.ascent*line/240+previous.border+beforePt-pitch)>.05)return;
  out.set(node.id,{line,beforePt});
  if(balance)model.push({id:node.id,geometry,line,border,beforePt,originalBefore:original,sourcePitchPt:pitch,
    internalPitchPt:source.sourceLineHeight===undefined?undefined:t.size*source.sourceLineHeight,lineCount:source.lineCount});
  previous={geometry,line,border};
 }
 if(out.size!==witness.rows.length)return;
 if(!balance)return out;
 const baseline=balancedAuthoredNativeRegion(initial,model)??out;
 return receiver?receiverBoundedRegion(initial,model,baseline)??baseline:baseline;
}

/** Choose only adjacent legal integer native auto-leading ratios from exact
 * pinned glyph metrics and independently reviewed physical source pitch and
 * line counts. Minimize cumulative signed quantization error within one
 * contiguous reviewed region, not image difference, page fill or native
 * renderer calibration. Both candidate ratios must be glyph-safe. */
export function nativeCumulativePitchLeading(rows:readonly {row:NativeDisplayRow;lineHeight:number;sourcePitchPt:number;sourceLines:number}[],unitRobust=false):number[]|undefined{
 if(rows.length<2||rows.length>32||!rows.some(r=>r.sourceLines>1))return;
 let error=0,nominalError=0,largest=0,nominalLargest=0,lines=0,changed=false,unitError=0,unitNominal=0,unitLargest=0,unitNominalLargest=0;const ratios:number[]=[];
 for(const {row,lineHeight,sourcePitchPt,sourceLines} of rows){
  if(!Number.isInteger(sourceLines)||!finite(sourceLines,1,12)||(lines+=sourceLines)>384||
    !finite(sourcePitchPt,6,27)||Math.abs(row.sizePt*lineHeight-sourcePitchPt)>.06)return;
  const g=getGeometry(row,true),nominal=nativeBodyRelativeLeading(row,lineHeight);
  if(!g||nominal===undefined)return;
  const natural=g.ascent+g.descent,ideal=sourcePitchPt/natural*240;
  const candidates=[...new Set([Math.floor(ideal),Math.ceil(ideal)])];
  if(candidates.some(r=>!finite(r,192,240)||Math.abs(r-nominal)>1||natural*r/240<g.inkTop+g.inkDepth+1))return;
  const delta=(r:number)=>(natural*r/240-sourcePitchPt)*sourceLines;
  // Word stores font and paragraph geometry in twips; receiving engines may
  // quantize both font-box components before applying auto leading. Bound
  // both legal mathematical projections without fitting to a renderer.
  const twip=(n:number)=>Math.round(n*20)/20;
  const unitNatural=twip(g.ascent)+twip(g.descent),unitDelta=(r:number)=>(twip(unitNatural*r/240)-sourcePitchPt)*sourceLines;
  if(unitRobust&&candidates.some(r=>twip(unitNatural*r/240)<g.inkTop+g.inkDepth+1))return;
  const objective=(r:number)=>unitRobust?Math.max(Math.abs(error+delta(r)),Math.abs(unitError+unitDelta(r))):Math.abs(error+delta(r));
  candidates.sort((a,b)=>objective(a)-objective(b)||Math.abs(a-nominal)-Math.abs(b-nominal)||a-b);
  const chosen=candidates[0];if(chosen===undefined)return;
  error+=delta(chosen);nominalError+=delta(nominal);unitError+=unitDelta(chosen);unitNominal+=unitDelta(nominal);
  unitLargest=Math.max(unitLargest,Math.abs(unitError));unitNominalLargest=Math.max(unitNominalLargest,Math.abs(unitNominal));
  largest=Math.max(largest,Math.abs(error));nominalLargest=Math.max(nominalLargest,Math.abs(nominalError));
  ratios.push(chosen);changed||=chosen!==nominal;
 }
 return changed&&(unitRobust?Math.max(Math.abs(error),Math.abs(unitError))<=Math.max(Math.abs(nominalError),Math.abs(unitNominal))+1e-7&&Math.max(largest,unitLargest)<=Math.max(nominalLargest,unitNominalLargest)+1e-7:Math.abs(error)<=Math.abs(nominalError)+1e-7&&largest<=nominalLargest+1e-7)?ratios:undefined;
}

/** Exact selected static native paragraph geometry for a verified source
 * adjacent interval. Uses the actual emitted auto/atLeast rule, preserving
 * the receiving application's natural wrap and minimum glyph box. */
export type NativeAdjacentGeometry={id:string;above:number;below:number;inkTop:number;inkDepth:number;border:number};
export function nativeAdjacentGeometry(node:ResumeNode,design:Partial<ResumeDesign>,auto:number|undefined,line:number|undefined,hasNativeBorder:boolean,availableWidthPt:number,verifiedExplicitBlanks=false):NativeAdjacentGeometry|undefined{
 const t=node.typography;if(!t?.font||!Object.hasOwn(historicalPortableFamilies,t.font)||!finite(t.size,6,24)||!(t.weight===400||t.weight===700)||t.underline||t.strike||t.tabWidth!==undefined||(t.letterSpacing??0)!==0||node.hidden||node.inlineAfter||node.style)return;
 const runs=richTextForNode(node);if(runs.map(r=>r.text).join('')!==node.text||runs.some(r=>r.strike||r.underline||r.href&&design.typography?.underlineLinks!==false||r.spacePt!==undefined&&(!verifiedExplicitBlanks||r.text!==" "||!finite(r.spacePt,1,16))||r.sizePt!==undefined&&r.sizePt!==t.size||r.bold&&t.weight!==700||r.italic&&!t.italic||r.bold&&design.typography?.emphasisFont&&design.typography.emphasisFont!==t.font))return;
 const g=getGeometry({text:node.text+(node.type==='bullet'?' •':''),family:t.font,sizePt:t.size,weight:t.weight,italic:!!t.italic,trackingPt:0},true);if(!g)return;
 if(node.dates){const d=design.typography?.date;if(node.type!=='role'||!d?.font||d.font!==t.font||d.size!==t.size||!d.italic)return;
  const date=getGeometry({text:node.dates,family:d.font,sizePt:d.size,weight:400,italic:true,trackingPt:0},true);if(!date||Math.abs(date.ascent-g.ascent)>.02||Math.abs(date.descent-g.descent)>.02||date.width+g.width>availableWidthPt*.8)return;g.inkTop=Math.max(g.inkTop,date.inkTop);g.inkDepth=Math.max(g.inkDepth,date.inkDepth);
 }
 if(node.trailingDetail){const d=node.trailingDetail.typography;if(node.type!=="paragraph"||node.children?.length||node.dates||node.trailingDetail.href||!d?.font||d.font!==t.font||d.size!==t.size||d.weight!==400||!d.italic)return;
  const detail=getGeometry({text:node.trailingDetail.text,family:d.font,sizePt:d.size,weight:400,italic:true,trackingPt:0},true);if(!detail||Math.abs(detail.ascent-g.ascent)>.02||Math.abs(detail.descent-g.descent)>.02||detail.width+g.width>availableWidthPt*.8)return;g.inkTop=Math.max(g.inkTop,detail.inkTop);g.inkDepth=Math.max(g.inkDepth,detail.inkDepth);
 }
 if(node.type==='section'&&g.width>availableWidthPt*.8)return;
 const natural=g.ascent+g.descent;
 // AtLeast is permitted only when its requested twips are at/below the
 // pinned native natural box. A larger minimum may distribute leading
 // differently in receivers, so it is not a source geometry premise.
 const ratio=auto!==undefined&&finite(auto,192,240)?auto/240:auto===undefined&&finite(line,6,60)&&line<=natural+.025?1:undefined;
 if(ratio===undefined||g.ascent*ratio<g.inkTop-.05||g.descent*ratio<g.inkDepth-.05)return;
 let border=0;if(node.dividerAfter){const d=node.dividerAfter;if(!hasNativeBorder||node.type!=='section'||!finite(d.widthPt,.25,3)||!finite(d.gapPt,0,24))return;border=Math.round(d.widthPt*8)/8+Math.round(d.gapPt);}else if(hasNativeBorder)return;
 return {id:node.id,above:g.ascent*ratio,below:g.descent*ratio,inkTop:g.inkTop,inkDepth:g.inkDepth,border};
}
export function nativePdfAdjacentBefore(previous:NativeAdjacentGeometry,next:NativeAdjacentGeometry,sourcePitchPt:number,currentBeforePt:number):number|undefined{
 if(!finite(sourcePitchPt,6,48)||sourcePitchPt<previous.inkDepth+next.inkTop+1||!finite(currentBeforePt,.01,24))return;
 const base=previous.below+previous.border+next.above,target=sourcePitchPt-base,rounded=Math.round(target*20)/20;
 if(!finite(rounded,.05,24)||Math.abs(rounded-currentBeforePt)>2||Math.abs(base+rounded-sourcePitchPt)>.0250001||Math.abs(base+rounded-sourcePitchPt)>=Math.abs(base+Math.round(currentBeforePt*20)/20-sourcePitchPt)-1e-7)return;
 return rounded;
}

/** Conservative native one-line width for a literal adopted bold title and
 * independent italic date cell. The exact legal half-point static metrics
 * leave spare width before any lexical spacing is applied. */
export function nativeAdoptedBoldTitleFits(node:ResumeNode,design:Partial<ResumeDesign>,widthPt:number):boolean{
 const t=node.typography;if(!t?.font||!Object.hasOwn(historicalPortableFamilies,t.font)||!finite(t.size,6,18)||t.weight!==700||t.italic||node.trailingDetail||!finite(widthPt,100,600))return false;
 const title=getGeometry({text:node.text,family:t.font,sizePt:t.size,weight:700,italic:false,trackingPt:0},true);if(!title||title.width>widthPt*.65)return false;
 if(!node.dates)return true;
 const d=design.typography?.date;if(node.type!=="role"||!d||d.font!==t.font||d.size!==t.size||!d.italic)return false;
 const date=getGeometry({text:node.dates,family:d.font,sizePt:d.size,weight:400,italic:true,trackingPt:0},true);
 return !!date&&title.width+date.width<=widthPt*.8;
}
