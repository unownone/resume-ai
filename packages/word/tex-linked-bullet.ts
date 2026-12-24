import type {ResumeNode,RichTextRun} from "../domain/types.ts";
import {nativeStyledBulletRuns,type NativeTexGlueRow} from "../domain/flow-layout.ts";
import {planReviewedPositionedBlanks,type VerifiedFace} from "./native-space-planner.ts";
import {nativeAdvanceVersion} from "./native-advance.ts";
import {historicalPortableFamilies} from "../fonts/historical.ts";

/** Natural one-line adopted literal item proof. Use only the chosen licensed
 * face and literal source width; no measured original PDF position claim.
 * Preserve every glyph/link/mark, and don't target a break or page width. */
export function planAdoptedTexLinkedBullet(node:ResumeNode,row:NativeTexGlueRow,face:VerifiedFace){
 const {font,identity}=face,text=node.text,size=row.sizePt,native=Math.round(size*2)/2;
 if(node.type!=="bullet"||node.id!==row.blockId||!historicalPortableFamilies[row.font]||identity.family!==row.font||identity.sha256!==row.assetSha256||
    identity.weight!==400||identity.italic||nativeAdvanceVersion(face)!==row.version||!Number.isFinite(row.widthPt)||row.widthPt<100||row.widthPt>600||
    !Number.isFinite(size)||size<6||size>18||native<=size||native-size>.25||!/^[A-Za-z0-9]+(?: [A-Za-z0-9]+){4,79}[.]?$/u.test(text))return;
 const shape=(s:string)=>{const r=font.layout(s,{},"latn",null,"ltr");if(r.glyphs.some(g=>!g.id)||r.positions.some(p=>p.yAdvance!==0||p.yOffset!==0||!Number.isFinite(p.xAdvance)))return;
  return r.glyphs.map((g,i)=>[g.id,r.positions[i].xAdvance,r.positions[i].yAdvance,r.positions[i].xOffset,r.positions[i].yOffset]);};
 const advance=(s:string,sz:number)=>shape(s)?.reduce((a,g)=>a+g[1],0)!*sz/font.unitsPerEm;
 const tokens=[...text.matchAll(/[^ ]+/gu)],sourceSpace=advance(" ",size);
 if(!(sourceSpace>size*.15&&sourceSpace<size*.65)||!Number.isFinite(advance(text,native))||advance(text,native)>row.widthPt*.8)return;
 let x=0;const words=[];
 for(const t of tokens){const w=advance(t[0],size);if(!Number.isFinite(w)||w<=0)return;
  words.push({start:t.index!,end:t.index!+t[0].length,sourceWidthPt:w,sourceLeftPt:x});
  x+=advance(t[0]+(t===tokens.at(-1)?"":" "),size);
 }
 if(Math.abs(x-advance(text,size))>.025||x>row.widthPt*.8)return;
 const evidence={kind:"linked-bullet" as const,blockId:row.blockId,blockSha256:row.blockSha256,font:row.font,sizePt:size,assetSha256:row.assetSha256,version:row.version,words};
 const runs=nativeStyledBulletRuns(node,evidence),plan=runs&&planReviewedPositionedBlanks(runs,evidence,face);
 if(!plan||!plan.some(p=>!!p.nativeSpacing))return;
 // Both legal native geometry and compensated natural advance have spare
 // width; the correction never changes line membership.
 const compensated=advance(text,native)+plan.reduce((a,p)=>a+(p.nativeSpacing??0)/20,0);
 if(!Number.isFinite(compensated)||compensated>row.widthPt*.8||compensated>advance(text,native))return;
 const marks=(rs:readonly RichTextRun[])=>rs.flatMap(r=>Array.from(r.text,c=>[c,r.href??null,!!r.underline,!!r.bold,!!r.italic,!!r.strike,c===" "?null:r.color??null]));
 if(JSON.stringify(marks(node.richText??[]))!==JSON.stringify(marks(plan.map(p=>p.run))))return;
 return plan;
}
