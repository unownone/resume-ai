import test from "node:test";
import assert from "node:assert/strict";
import type {PdfFontEvidence} from "./pdf-font-review.ts";
import {proposePdfFonts} from "./pdf-font-review.ts";
import {proposePdfColors} from "./pdf-visual-review.ts";
import {stageImport,type ImportEvidence} from "../server/import-evidence.ts";
import {classifyPdfSourceRegions,proposePdfEditableFlow} from "./pdf-region-review.ts";
import {proposePdfTrailingDetails,attachPdfTrailingDetail,detachPdfTrailingDetail,proposePdfTrailingDetailTypography,applyPdfTrailingDetailTypography} from "./pdf-trailing-detail-review.ts";
const data=[
 ["h",1,"Identity example",40,40,350,52,"NotoSans-Bold"],
 ["l1",1,"Left heading",40,100,120,110,"NotoSans-Bold"],["l2",1,"Left body",40,125,125,135,"NotoSans-Regular"],["l3",1,"Left final",40,150,150,160,"NotoSans-Regular"],
 ["r1",1,"Right heading",170,100,550,110,"NotoSans-Bold"],["r2",1,"Right body",170,125,500,135,"NotoSans-Regular"],["r3",1,"Right final",170,150,530,160,"NotoSans-Regular"],
 ["a",2,"Independent certificate alpha",40,50,250,60,"NotoSans-Bold"],["x",2,"Completed",480,50,550,60,"NotoSans-Italic"],
 ["b",2,"Independent workshop beta",40,64,255,74,"NotoSans-Bold"],["y",2,"Verified",490,64,550,74,"NotoSans-Italic"],
 ["p",2,"Other full width paragraph",40,100,550,110,"NotoSans-Regular"],
] as const;
function source():PdfFontEvidence{
 const rows=data.map(([sourceId,page,text])=>({sourceId,page,kind:"paragraph" as const,runs:[{text}]}));
 const geom=data.map(([sourceId,page,,l,t,r,b])=>({sourceId,page,bbox:[l,t,r,b] as [number,number,number,number],measuredSizePt:10}));
 return {evidence:{format:"pdf",rows},pages:[1,2].map(page=>({page,widthPt:595,heightPt:842,rotation:0,rows:geom.filter(r=>r.page===page)})),warnings:[],
  observedFaceNames:Object.fromEntries(data.map(([id,,,,,,,face])=>[id,face])),
  visualEvidence:{pages:[],rows:Object.fromEntries(data.map(([id,,text,l,t,r,b,face])=>[id,[{text,start:0,end:text.length,bbox:[l,t,r,b],sizePt:10,faceName:face,color:"#000000"}]]))}};
}
test("two independent same-region right cells attach arbitrary literal details, preserve exact order, and re-prove title/detail typography",()=>{
 const s=source();const raw=s.evidence;
 assert.deepEqual(classifyPdfSourceRegions(s)?.map(r=>r.mode),["columns","single"]);
 const pairs=proposePdfTrailingDetails(s,raw);assert.deepEqual(pairs.map(p=>p.text),["Completed","Verified"]);
 let review:ImportEvidence=raw;for(const p of pairs)review=attachPdfTrailingDetail(s,review,p);
 const stage=stageImport(review);
 assert.equal(stage.children.find(n=>n.trailingDetail?.text==="Completed")?.type,"paragraph");
 assert.equal(review.rows.length,raw.rows.length-2);
 assert(proposePdfEditableFlow(s,review,stage.provenance,stage.children,{details:pairs}));
 assert.equal(proposePdfEditableFlow(s,review,stage.provenance,stage.children),undefined);
 const typography=proposePdfTrailingDetailTypography(s,review,stage.provenance,stage.children,pairs);
 assert.equal(typography.length,2);assert.deepEqual(typography[0].typography,{font:"Noto Sans",weight:400,italic:true,size:10,color:"#000000"});
 assert.equal(typography[0].titleTypography.weight,700);
 const styled=applyPdfTrailingDetailTypography(stage.children,typography);
 assert.equal(styled.find(n=>n.trailingDetail?.text==="Completed")?.trailingDetail?.typography?.italic,true);
 assert.equal(proposePdfFonts(s,review,stage.provenance,stage.children,[],[],false,pairs).filter(p=>p.sourceId==="a"||p.sourceId==="b").length,2);
 assert.equal(proposePdfColors(s,review,stage.provenance,stage.children,[],[],false,pairs).filter(p=>p.sourceId==="a"||p.sourceId==="b").length,2);
 assert.equal(proposePdfFonts(s,review,stage.provenance,stage.children).filter(p=>p.sourceId==="a"||p.sourceId==="b").length,0);
 for(const p of pairs)review=detachPdfTrailingDetail(s,review,p);
 assert.deepEqual(review,raw);
});
test("single coincidence, different face, wrong right edge, linked/mutated detail and changed reviewed title reject",()=>{
 for(const mutate of [
  (s:PdfFontEvidence)=>{s.pages[1].rows.find(r=>r.sourceId==="y")!.bbox[2]=545},
  (s:PdfFontEvidence)=>{s.observedFaceNames!.y="NotoSans-Regular"},
  (s:PdfFontEvidence)=>{s.visualEvidence!.rows.y[0].faceName="NotoSans-Regular"},
  (s:PdfFontEvidence)=>{s.evidence.rows.find(r=>r.sourceId==="y")!.runs[0].link={href:"https://example.test",evidence:"exact-annotation-span"}},
  (s:PdfFontEvidence)=>{s.pages[1].rows.find(r=>r.sourceId==="y")!.bbox[3]+=2},
 ]){
  const s=source();mutate(s);assert.equal(proposePdfTrailingDetails(s,s.evidence).length,0);
 }
 const s=source(),pair=proposePdfTrailingDetails(s,s.evidence)[0];const r=attachPdfTrailingDetail(s,s.evidence,pair);
 r.rows.find(x=>x.sourceId===pair.labelSourceId)!.runs=[{text:"Changed"}];
 assert.throws(()=>detachPdfTrailingDetail(s,r,pair),/no longer matches/);
});

test("explicit historical choice preserves independent title and right detail typography without changing text or marks",()=>{
 const s=source(),pairs=proposePdfTrailingDetails(s,s.evidence);let review:ImportEvidence=s.evidence;
 for(const pair of pairs)review=attachPdfTrailingDetail(s,review,pair);
 const staged=stageImport(review),ordinary=proposePdfTrailingDetailTypography(s,review,staged.provenance,staged.children,pairs);
 const alias="Noto Sans (2.004)",selected=proposePdfTrailingDetailTypography(s,review,staged.provenance,staged.children,pairs,alias);
 assert.equal(selected.length,2);assert(selected.every(p=>p.titleTypography.font===alias&&p.typography.font===alias));
 for(let i=0;i<selected.length;i++)assert.deepEqual(selected[i],{...ordinary[i],typography:{...ordinary[i].typography,font:alias},titleTypography:{...ordinary[i].titleTypography,font:alias}});
 const applied=applyPdfTrailingDetailTypography(staged.children,selected);
 for(const p of selected){const n=applied.find(x=>x.id===p.blockId),old=staged.children.find(x=>x.id===p.blockId);assert.equal(n?.text,old?.text);assert.deepEqual(n?.richText,old?.richText);assert.equal(n?.trailingDetail?.text,old?.trailingDetail?.text);assert.equal(n?.trailingDetail?.typography?.font,alias);}
 assert.deepEqual(proposePdfTrailingDetailTypography(s,review,staged.provenance,staged.children,pairs,"Noto Sans"),ordinary);
 assert.deepEqual(proposePdfTrailingDetailTypography(s,review,staged.provenance,staged.children,pairs,"__proto__"),ordinary);
 // A different independently verified title family must not be substituted.
 for(const id of ["a","b"]){s.observedFaceNames![id]="Inter-Bold";s.visualEvidence!.rows[id][0].faceName="Inter-Bold";}
 const different=proposePdfTrailingDetailTypography(s,review,staged.provenance,staged.children,pairs,alias);
 assert.equal(different.length,2);assert(different.every(p=>p.titleTypography.font==="Inter"&&p.typography.font===alias));
});

test('adjacent native PDF review accepts only complete independently measured right-cell static source/preview rows',async()=>{
 const s=source(),versions=(await import('../packages/fonts/source-font-versions.json',{with:{type:'json'}})).default,alias='Noto Sans (2.004)';
 const visual=s.visualEvidence!;visual.fontResources={};visual.rowFontResources={};visual.paintFontResources={};
 for(const [j,sr] of s.evidence.rows.entries()){
  if(sr.page!==2)continue;const face=versions.records.find(f=>f.version==='2.004'&&f.postScript===s.observedFaceNames![sr.sourceId])!;
  const resourceId=face.postScript,key=sr.page+':'+resourceId;
  visual.fontResources[key]={page:sr.page,resourceId,faceName:face.postScript,version:{version:face.version,headRevisionFixed:face.headRevisionFixed,evidence:'converted-sfnt-name-head'},glyphWidths:[...new Set('ailmnrbcdh')].sort().map(unicode=>({unicode,widthEm:(face.widths as Record<string,number>)[String(unicode.codePointAt(0)!)]!/face.unitsPerEm}))};
  visual.rowFontResources[sr.sourceId]=key;visual.paintFontResources[sr.page+':'+j]={sourceId:sr.sourceId,resourceKey:key};visual.rows[sr.sourceId][0].paintIndex=j;
 }
 const details=proposePdfTrailingDetails(s,s.evidence);assert.equal(details.length,2);let review:ImportEvidence=s.evidence;for(const pair of details)review=attachPdfTrailingDetail(s,review,pair);
 const staged=stageImport(review),typography=proposePdfTrailingDetailTypography(s,review,staged.provenance,staged.children,details,alias),children=applyPdfTrailingDetailTypography(staged.children,typography);
 const rows=children.filter(n=>n.trailingDetail);rows[0].typography={...rows[0].typography,letterSpacing:0};rows[1].typography={...rows[1].typography,letterSpacing:0,spaceBefore:.45};
 const plan=proposePdfEditableFlow(s,review,staged.provenance,staged.children,{details});assert(plan);const design={flowPlan:plan,paper:'A4' as const};
 const metrics:import('./Preview.tsx').RegionParagraphMetric[]=rows.map((n,j)=>({id:n.id,segment:1,region:'main',lines:1,lineCount:1,size:10,lineHeight:13.55,top:50+j*14,height:13.55,baseline:60+j*14,lastBaseline:60+j*14,left:40,marginBefore:j?.45:0,nativeAuthoredInk:[{part:'body',text:n.text,face:{font:alias,weight:700,italic:false},sizePt:10,ascentPt:7,descentPt:2},{part:'detail',text:n.trailingDetail!.text,face:{font:alias,weight:400,italic:true},sizePt:10,ascentPt:7,descentPt:2}]}));
 const {proposeNativePdfAdjacent}=await import('./pdf-region-spacing.ts');const input={source:s,review,provenance:staged.provenance,proofChildren:staged.children,children,plan,dates:[],joins:[],details};
 const result=proposeNativePdfAdjacent(input,metrics,design);assert(result);assert.equal(result.pairs.length,1);
 const wrong=structuredClone(metrics);wrong[1].nativeAuthoredInk![1].face.italic=false;assert.equal(proposeNativePdfAdjacent(input,wrong,design),undefined);
 const wrapped=structuredClone(metrics);wrapped[1].lines=2;assert.equal(proposeNativePdfAdjacent(input,wrapped,design),undefined);
 const changed=structuredClone(input);changed.children.find(n=>n.id===rows[1].id)!.trailingDetail!.href='https://example.test';assert.equal(proposeNativePdfAdjacent(changed,metrics,design),undefined);
});
