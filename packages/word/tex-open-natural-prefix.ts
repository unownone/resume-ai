import type {RichTextRun} from "../domain/types.ts";
import type {NativeAuthoredTerminalEntry} from "../domain/flow-layout.ts";
import {nativeAdvanceVersion,planNativeAdvanceFragments} from "./native-advance.ts";
import type {VerifiedFace} from "./native-space-planner.ts";

/** Native-only adopted natural metric correction for the complete ordinary
 * prefix preceding the first marked token. The raw source review supplies
 * the prefix boundary, not source line membership or paragraph closure. */
export function planOpenNaturalPrefix(runs:readonly RichTextRun[],entry:NativeAuthoredTerminalEntry,sizePt:number,widthPt:number,face:VerifiedFace):{run:RichTextRun;nativeSpacing?:number}[]|undefined{
 const proof=entry.naturalPrefix,first=runs[0],version=nativeAdvanceVersion(face),native=Math.round(sizePt*2)/2;
 if(!proof||!first||!runs[1]?.href||!version||face.identity.sha256!==proof.assetSha256||face.identity.weight!==400||face.identity.italic||native<=sizePt||native-sizePt>.25||
    !Number.isFinite(widthPt)||widthPt<100||widthPt>600||!Number.isInteger(proof.end)||proof.end<12||proof.end>1000||
    first.text.length!==proof.end+1||!first.text.endsWith(" ")||first.href||first.underline||runs.some(r=>r.bold||r.italic||r.strike||r.sizePt!==undefined||r.spacePt!==undefined))return;
 const text=runs.map(r=>r.text).join(""),prefix=first.text.slice(0,-1);
 if(text.length>2000||!/^[A-Za-z0-9.,:;!?()'"\-]+(?: [A-Za-z0-9.,:;!?()'"\-]+)+$/u.test(text)||!runs.some(r=>r.underline))return;
 const glyphs=(s:string)=>{const q=face.font.layout(s,{},"latn",null,"ltr");if(q.glyphs.some(g=>!g.id)||q.positions.some(p=>p.yAdvance!==0||p.yOffset!==0||!Number.isFinite(p.xAdvance)))return;return q.glyphs.map((g,i)=>[g.id,q.positions[i].xAdvance,q.positions[i].xOffset,q.positions[i].yOffset]);};
 const shape=(s:string)=>glyphs(s)?.reduce((a,g)=>a+g[1],0)!/face.font.unitsPerEm;
 const tokens=[...prefix.matchAll(/[^ ]+ (?=\S)/gu)].map(w=>({start:w.index!,end:w.index!+w[0].length,sourceWidthPt:shape(w[0].slice(0,-1))*sizePt,sourceAdvancePt:shape(w[0])*sizePt})).filter(t=>!/[.!?:]/u.test(prefix.slice(t.start,t.end-1)));
 const plan=planNativeAdvanceFragments(prefix,{blockId:entry.blockId,blockSha256:entry.blockSha256,font:face.identity.family,weight:400,italic:false,sizePt,assetSha256:proof.assetSha256,version,tokens},face,new Map(),true);
 if(!plan)return;
 const out=[...plan.parts.map(p=>({run:{...first,text:p.text},...(p.spacingTwips!==undefined?{nativeSpacing:p.spacingTwips}:{})})),{run:{...first,text:" "}},...runs.slice(1).map(run=>({run}))];
 // Glyph shaping and original hyperlink/underline membership must survive
 // the native run split. No ordinary separator or marked token changes.
 const originalShape=glyphs(text),split=out.map(p=>glyphs(p.run.text));if(!originalShape||!split.every(Boolean)||JSON.stringify(originalShape)!==JSON.stringify(split.flat()))return;
 if(out.map(p=>p.run.text).join("")!==text)return;
 const words=[...text.matchAll(/[^ ]+/gu)].map(m=>({start:m.index!,end:m.index!+m[0].length}));
 const markIntervals:{start:number;end:number}[]=[];let off=0;for(const r of runs){if(r.href||r.underline)markIntervals.push({start:off,end:off+r.text.length});off+=r.text.length;}
 // Check both whole-word and legal literal hyphen break inventories; also
 // allow receivers to treat link/underlined runs as unbreakable units.
 const hyphen=words.flatMap(w=>{let start=w.start;const a:{start:number;end:number}[]=[];for(let i=start;i<w.end;i++)if(text[i]==="-"){a.push({start,end:i+1});start=i+1;}return [...a,{start,end:w.end}];});
 const atomic=(pieces:typeof words)=>pieces.reduce<typeof words>((a,p)=>{const m=markIntervals.find(m=>p.start>=m.start&&p.end<=m.end);if(m){if(!a.some(x=>x.start===m.start))a.push(m);}else a.push(p);return a;},[]);
 const membership=(pieces:typeof words,adjust:boolean):number[]|undefined=>{let start=0;const breaks:number[]=[];while(start<pieces.length){let end=start+1;for(;end<=pieces.length;end++){const a=pieces[start].start,b=pieces[end-1].end;if(plan.fragments.some(f=>f.start<a&&f.end>a||f.start<b&&f.end>b))return;
  const width=shape(text.slice(a,b))*native-(adjust?plan.fragments.filter(f=>f.start>=a&&f.end<=b).reduce((sum,f)=>sum+(f.end-f.start)/20,0):0);
  if(!Number.isFinite(width)||Math.abs(width-widthPt)<.2)return;if(width>widthPt)break;
 }end--;if(end<=start)return;breaks.push(pieces[end-1].end);start=end;}return breaks;};
 for(const pieces of [words,hyphen,atomic(words),atomic(hyphen)]){const ordinary=membership(pieces,false),corrected=membership(pieces,true);if(!ordinary||!corrected||JSON.stringify(ordinary)!==JSON.stringify(corrected))return;}
 return out;
}
