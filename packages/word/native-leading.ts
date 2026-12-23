import metrics from "./native-face-metrics.json" with {type:"json"};
import pinned from "../fonts/pinned.json" with {type:"json"};
import bundled from "../fonts/portable-bundled.json" with {type:"json"};
import type {ResumeDesign,ResumeNode} from "../domain/types.ts";
import {richTextForNode} from "../domain/rich-text.ts";

type FaceMetric={sha256:string;em:number;ascent:number;descent:number;glyphs:Record<string,[number,number,number]>};
const faces=metrics as unknown as Record<string,Record<string,FaceMetric>>;
const manifest:Record<string,readonly {sha256:string;style:string;weight:number}[]>={
 ...pinned,...Object.fromEntries(Object.entries(bundled).map(([family,value])=>[family,value.faces])),
};
export type NativeDisplayRow={text:string;family:string;sizePt:number;weight:400|700;italic:boolean;trackingPt?:number};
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
