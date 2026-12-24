import type {RichTextRun} from "../domain/types.ts";
import type {NativeTexSentenceGapRow} from "../domain/flow-layout.ts";
import type {VerifiedFace} from "./native-space-planner.ts";
import {nativeAdvanceVersion} from "./native-advance.ts";
import {historicalPortableFamilies} from "../fonts/historical.ts";
import {sliceInlineRuns} from "../domain/rich-text.ts";
export const texSentenceGapModel="luaotfload-article-sentence-gap-v1" as const;
// Independently compiled pinned LuaHBTeX/static original TTF (article,
// fontspec, 9.9626bp): fontdimen2=2.59999pt; fontdimen7=.86667pt;
// sfcode period=3000, lowercase a=1000. Do not assume another family
// inherits this selected font's measured natural extra-space ratio.
const verifiedExtraSpaceRatio:Readonly<Record<string,number>>=Object.freeze({"89c3c497f618fdaa0b2d1e98fef93582f28c71debd2c4a8cdf41f190ced2909d":1/3});
/** Adopted licensed selected face, standard article lowercase period +
 * uppercase sentence boundary, ordinary spacefactor=3000. The natural
 * extra space is one third of this exact chosen font's ordinary advance.
 * No original font identity, source raster, forced split or target width. */
export function planAdoptedTexSentenceGaps(runs:readonly RichTextRun[],row:NativeTexSentenceGapRow,face:VerifiedFace):{runs:RichTextRun[];offsets:Map<number,number>}|undefined{
 const {font,identity}=face,text=runs.map(r=>r.text).join("");
 if(!Object.hasOwn(historicalPortableFamilies,row.font)||row.font!==identity.family||identity.weight!==400||identity.italic||row.assetSha256!==identity.sha256||row.version!==nativeAdvanceVersion(face)||
    !Number.isFinite(row.sizePt)||row.sizePt<6||row.sizePt>18||!Number.isFinite(row.widthPt)||row.widthPt<100||row.widthPt>600||
    text!==text.trim()||!/^[A-Za-z0-9.,:;!?()'"\- ]+$/u.test(text)||/ {2,}/u.test(text)||text.length>1800||
    runs.some(r=>r.href||r.bold||r.italic||r.underline||r.strike||r.color||r.sizePt!==undefined||r.spacePt!==undefined)||!row.offsets.length||row.offsets.length>4)return;
 const expected=[...text.matchAll(/[a-z]\. (?=[A-Z])/gu)].map(m=>m.index!+2);
 if(JSON.stringify(expected)!==JSON.stringify(row.offsets))return;
 try{
  const shape=(s:string)=>{const r=font.layout(s,{},"latn",null,"ltr");if(r.glyphs.some(g=>!g.id)||r.positions.some(p=>p.yAdvance!==0||p.yOffset!==0))return;return r.glyphs.map((g,i)=>[g.id,r.positions[i].xAdvance,r.positions[i].xOffset,r.positions[i].yOffset]);};
  const space=shape(" ");if(!space||space.length!==1)return;
  const ratio=verifiedExtraSpaceRatio[identity.sha256];if(ratio===undefined)return;
  const ordinary=space[0][1]*row.sizePt/font.unitsPerEm,gap=ordinary*(1+ratio);
  if(!(ordinary>row.sizePt*.15&&ordinary<row.sizePt*.4)||!(gap>ordinary&&gap<row.sizePt*.65))return;
  const out:RichTextRun[]=[],offsets=new Map<number,number>();let cursor=0;
  for(const at of row.offsets){out.push(...sliceInlineRuns(runs,cursor,at),{text:" ",spacePt:gap});offsets.set(at,gap);cursor=at+1;}
  out.push(...sliceInlineRuns(runs,cursor,text.length));
  const original=shape(text),split=out.map(r=>shape(r.text));if(!original||!split.every(Boolean)||JSON.stringify(original)!==JSON.stringify(split.flat())||out.map(r=>r.text).join("")!==text)return;
  return {runs:out,offsets};
 }catch{return;}
}
