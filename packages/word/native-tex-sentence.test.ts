import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {loadNativeAdvanceFace,nativeAdvanceVersion,planNativeAdvanceFragments} from "./native-advance.ts";
import {planNativeTexSentenceAdvance} from "./native-tex-sentence.ts";
import type {NativeAdvanceRow} from "../domain/flow-layout.ts";

test("reviewed authored sentence gap transports only existing positive blank alongside ordinary native rounding",async()=>{
 const font="Noto Sans (2.004)",sizePt=9.9626,fetcher=async(asset:string)=>new Response(readFileSync(new URL("../../public"+asset,import.meta.url)));
 const face=await loadNativeAdvanceFace({family:font,weight:400,italic:false},fetcher);assert(face);
 const text="Mapped high-risk controls to specific evidence, frequencies and reviewers. Created reporting templates for remediation work and surfaced exceptions during planning meetings.";
 const width=(s:string)=>face.font.layout(s,{},"latn",null,"ltr").positions.reduce((sum,p)=>sum+p.xAdvance,0)*sizePt/face.font.unitsPerEm;
 const row:NativeAdvanceRow={blockId:"fictional-row",blockSha256:"1".repeat(64),font,weight:400,italic:false,sizePt,assetSha256:face.identity.sha256,version:nativeAdvanceVersion(face)!,tokens:[...text.matchAll(/[^ ]+ (?=\S)/gu)].map(m=>({start:m.index!,end:m.index!+m[0].length,sourceWidthPt:width(m[0].slice(0,-1)),sourceAdvancePt:width(m[0])}))};
 const at=text.indexOf(". ")+1,gap=width(" ")*4/3,offsets=new Map([[at,gap]]),body=510.2362;
 const ordinary=planNativeAdvanceFragments(text,row,face);assert(ordinary);
 const plan=planNativeTexSentenceAdvance(text,row,face,body,510.25,offsets);assert(plan);
 assert.equal(plan.parts.map(r=>r.text).join(""),text);
 assert.equal(plan.parts.filter(r=>(r.spacingTwips??0)>0).length,1);
 assert.equal(plan.parts.find(r=>(r.spacingTwips??0)>0)?.text," ");
 assert(plan.fragments.length>0&&plan.fragments.length<ordinary.fragments.length);
 assert.equal(planNativeTexSentenceAdvance(text,row,face,body,body,new Map()),undefined);
 assert.equal(planNativeTexSentenceAdvance(text,row,face,body,body,new Map([[at-1,gap]])),undefined);
 assert.equal(planNativeTexSentenceAdvance(text,row,face,body,body,new Map([[at,width(" ")]])),undefined);
 assert.equal(planNativeTexSentenceAdvance(text,row,face,body,body,new Map([[at,gap+5]])),undefined);
 assert.equal(planNativeTexSentenceAdvance(text,row,face,body,body+1,offsets),undefined);
 assert.equal(planNativeTexSentenceAdvance(text,{...row,assetSha256:"0".repeat(64)},face,body,body,offsets),undefined);
 // A physical line width between the ordinary and corrected natural
 // first-line candidates must never authorize a native wrap adjustment.
 const ambiguous=width(text.slice(0,text.indexOf(" remediation")))+(gap-width(" "))/2;
 assert.equal(planNativeTexSentenceAdvance(text,row,face,ambiguous,ambiguous,offsets),undefined);
});
