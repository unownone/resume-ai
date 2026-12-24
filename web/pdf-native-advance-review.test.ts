import {test} from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {loadNativeAdvanceFace} from "../packages/word/native-advance.ts";
import {reviewPdfNativeAdvances} from "./pdf-native-advance-review.ts";
import {proposePdfContinuations,attachPdfContinuation,groupedPdfBullet} from "./pdf-continuation-review.ts";
import {stageImport} from "../server/import-evidence.ts";
import type {PdfFontEvidence} from "./pdf-font-review.ts";
import {applicableNativeAdvanceWitnesses} from "../packages/domain/flow-layout.ts";
const sourceLines=[{"text":"Backend-focused engineer with five years of experience delivering dependable multitenant services, migration","words":[{"word":"Backend-focused","start":0,"end":15,"left":44.63999938964844,"right":128.1867218017578},{"word":"engineer","start":16,"end":24,"left":130.97625732421875,"right":172.4507293701172},{"word":"with","start":25,"end":29,"left":175.25022888183594,"right":194.9563446044922},{"word":"five","start":30,"end":34,"left":197.76580810546875,"right":215.08087158203125},{"word":"years","start":35,"end":40,"left":217.8704071044922,"right":243.8031463623047},{"word":"of","start":41,"end":43,"left":246.60264587402344,"right":256.26641845703125},{"word":"experience","start":44,"end":54,"left":259.06591796875,"right":311.4494934082031},{"word":"delivering","start":55,"end":65,"left":314.25897216796875,"right":360.4556884765625},{"word":"dependable","start":66,"end":76,"left":363.25518798828125,"right":418.9662780761719},{"word":"multitenant","start":77,"end":88,"left":421.7657775878906,"right":474.2190246582031},{"word":"services,","start":89,"end":98,"left":477.0185241699219,"right":519.6287841796875},{"word":"migration","start":99,"end":108,"left":522.438232421875,"right":566.5728149414062}],"size":9.962639808654785},{"text":"tooling and developer workflows. Enjoys measurable operational outcomes and clear incident documentation.","words":[{"word":"tooling","start":0,"end":7,"left":44.63999938964844,"right":76.58023071289062},{"word":"and","start":8,"end":11,"left":79.36976623535156,"right":96.95382690429688},{"word":"developer","start":12,"end":21,"left":99.75332641601562,"right":146.7371368408203},{"word":"workflows.","start":22,"end":32,"left":149.53663635253906,"right":201.04351806640625},{"word":"Enjoys","start":33,"end":39,"left":204.76954650878906,"right":235.70355224609375},{"word":"measurable","start":40,"end":50,"left":238.5030517578125,"right":293.55657958984375},{"word":"operational","start":51,"end":62,"left":296.3560791015625,"right":349.1380920410156},{"word":"outcomes","start":63,"end":71,"left":351.9375915527344,"right":398.4331970214844},{"word":"and","start":72,"end":75,"left":401.2326965332031,"right":418.8167419433594},{"word":"clear","start":76,"end":81,"left":421.6162414550781,"right":444.9786376953125},{"word":"incident","start":82,"end":90,"left":447.77813720703125,"right":485.2276611328125},{"word":"documentation.","start":91,"end":105,"left":488.02716064453125,"right":561.4120483398438}],"size":9.962639808654785}];
const fetcher=async(path:string)=>new Response(Uint8Array.from(await readFile(new URL("../public"+path,import.meta.url))));
const pinned=await loadNativeAdvanceFace({family:"Inter",weight:400,italic:false},fetcher);assert(pinned);
function fixture(){
 const measuredSizePt=9.9626,faceName="Inter-Regular",sourceRows=sourceLines.map((line,i)=>({sourceId:"source-"+i,page:1,kind:"paragraph" as const,runs:[{text:line.text}],observedFont:faceName}));
 const pages=[{page:1,widthPt:612,heightPt:792,rotation:0,rows:sourceLines.map((line,i)=>({sourceId:"source-"+i,measuredSizePt,bbox:[line.words[0].left,129.197+i*11.956-measuredSizePt,line.words.at(-1)!.right,129.197+i*11.956] as [number,number,number,number]}))}];
 const lexicalWords=Object.fromEntries(sourceLines.map((line,i)=>["source-"+i,line.words.map(w=>({start:w.start,end:w.end,text:w.word,faceName,sizePt:measuredSizePt,paintIndex:i,leftPt:w.left,rightPt:w.right,widthPt:w.right-w.left}))]));
 const visualRows=Object.fromEntries(sourceLines.map((line,i)=>["source-"+i,[{text:line.text,start:0,end:line.text.length,bbox:pages[0].rows[i].bbox,faceName,sizePt:measuredSizePt,paintIndex:i,wordAdvances:line.words.slice(0,-1).map((w,j)=>({offset:w.end,em:(line.words[j+1].left-w.right)/measuredSizePt}))}]]));
 const chars=[...new Set(sourceLines.flatMap(line=>[...line.text].filter(c=>/\S/u.test(c))))].sort();
 const glyphWidths=chars.map(unicode=>({unicode,widthEm:pinned!.font.glyphForCodePoint(unicode.codePointAt(0)!).advanceWidth/pinned!.font.unitsPerEm}));
 const source:PdfFontEvidence={evidence:{format:"pdf",rows:sourceRows},pages,warnings:[],observedFaceNames:{"source-0":faceName,"source-1":faceName},visualEvidence:{pages:[],rows:visualRows,lexicalWords,fontResources:{"1:font":{page:1,resourceId:"font",faceName,version:{version:"4.001",headRevisionFixed:Math.round(4.001*65536),evidence:"converted-sfnt-name-head"},glyphWidths}},rowFontResources:{"source-0":"1:font","source-1":"1:font"}}};
 const pairs=proposePdfContinuations(source,source.evidence);assert.equal(pairs.length,1);
 const review=attachPdfContinuation(source,source.evidence,pairs[0]),stage=stageImport(review);
 const children=stage.children.map(n=>({...n,typography:{font:"Inter",weight:400,italic:false,size:measuredSizePt,align:"left" as const}}));
 const design={paper:"Letter" as const,font:"Inter",size:11,gap:14,margin:16,align:"left" as const,color:"#006b58"};
 return {source,review,refs:stage.provenance,children,pairs,design};
}
test("source version, glyph widths, word paint geometry and exact joined plain review independently witness native advance compensation",async()=>{
 const f=fixture(),run=(x= f)=>reviewPdfNativeAdvances(x.source,x.review,x.refs,x.children,x.pairs,x.design,fetcher);
 const witness=await run();assert(witness);assert.equal(witness.rows.length,1);
 assert.equal(witness.rows[0].version,"4.001");assert.equal(witness.rows[0].tokens.length,22);
 assert.ok(applicableNativeAdvanceWitnesses({children:f.children,design:{...f.design,nativeAdvanceWitnesses:witness}}));
 for(const mutate of [
  (x:ReturnType<typeof fixture>)=>{delete x.source.visualEvidence!.fontResources!["1:font"].version;},
  (x:ReturnType<typeof fixture>)=>{x.source.visualEvidence!.fontResources!["1:font"].glyphWidths[0].widthEm+=.05;},
  (x:ReturnType<typeof fixture>)=>{x.source.visualEvidence!.lexicalWords!["source-0"][0].paintIndex=999;},
  (x:ReturnType<typeof fixture>)=>{x.children[0].text+=" changed";},
  (x:ReturnType<typeof fixture>)=>{x.children[0].richText![0].href="https://example.test";},
 ]){const changed=fixture();mutate(changed);assert.equal(await run(changed),undefined);}
});

function bulletFixture(join:boolean){
 const f=fixture(),source=f.source,row=source.evidence.rows[0],page=source.pages[0],g=page.rows[0],words=source.visualEvidence!.lexicalWords![row.sourceId],spans=source.visualEvidence!.rows[row.sourceId],span=spans[0],size=g.measuredSizePt!;
 const markerWidth=pinned!.font.glyphForCodePoint(0x2022).advanceWidth/pinned!.font.unitsPerEm*size,markerGap=4.9813,markerLeft=words[0].leftPt-markerWidth-markerGap;
 row.runs[0].text="• "+row.runs[0].text;g.bbox[0]=markerLeft;span.text=row.runs[0].text;span.end+=2;span.bbox=g.bbox;
 span.wordAdvances=[{offset:1,em:markerGap/size},...span.wordAdvances!.map(x=>({...x,offset:x.offset+2}))];
 source.visualEvidence!.lexicalWords![row.sourceId]=[{start:0,end:1,text:"•",faceName:words[0].faceName,sizePt:size,paintIndex:0,leftPt:markerLeft,rightPt:markerLeft+markerWidth,widthPt:markerWidth},...words.map(w=>({...w,start:w.start+2,end:w.end+2}))];
 if(join){
  const terminal=source.evidence.rows[1],end=source.visualEvidence!.lexicalWords![terminal.sourceId][1].end,endX=source.visualEvidence!.lexicalWords![terminal.sourceId][1].rightPt;
  terminal.runs[0].text=terminal.runs[0].text.slice(0,end);
  const g2=page.rows[1],s=source.visualEvidence!.rows[terminal.sourceId][0];g2.bbox[2]=endX;s.bbox=g2.bbox;s.text=terminal.runs[0].text;s.end=end;s.wordAdvances=s.wordAdvances!.slice(0,1);
  source.visualEvidence!.lexicalWords![terminal.sourceId]=source.visualEvidence!.lexicalWords![terminal.sourceId].slice(0,2);
 }else{
  source.evidence.rows.splice(1);page.rows.splice(1);
 }
 const grouped=groupedPdfBullet(row);assert(grouped);
 const base={...source.evidence,rows:[grouped,...source.evidence.rows.slice(1)]},pairs=proposePdfContinuations(source,base);
 assert.equal(pairs.length,join?1:0);
 const review=join?attachPdfContinuation(source,base,pairs[0]):base,staged=stageImport(review),list=staged.children[0],body=list.children![0];
 body.typography={font:"Inter",weight:400,italic:false,size,align:"left"};
 body.listStyle={marker:"bullet",indent:(markerWidth+markerGap+1)/size,markerInset:1};
 return {...f,source,review,pairs,refs:staged.provenance,children:staged.children,body};
}
test("source bullet lexical proof excludes separately verified literal marker and leaves short terminal row untouched",async()=>{
 const f=bulletFixture(true),witness=await reviewPdfNativeAdvances(f.source,f.review,f.refs,f.children,f.pairs,f.design,fetcher);assert(witness);
 assert.equal(witness.rows.length,1);assert.equal(witness.rows[0].blockId,f.body.id);assert.equal(witness.rows[0].tokens.length,11);
 assert.equal(witness.rows[0].tokens[0].start,0);assert(witness.rows[0].tokens.every(t=>t.end<=sourceLines[0].text.length));
 assert.ok(applicableNativeAdvanceWitnesses({children:f.children,design:{...f.design,nativeAdvanceWitnesses:witness}}));
 const wrong=bulletFixture(true);wrong.body.listStyle!.markerInset!+=.5;
 assert.equal(await reviewPdfNativeAdvances(wrong.source,wrong.review,wrong.refs,wrong.children,wrong.pairs,wrong.design,fetcher),undefined);
 const wrongMarker=bulletFixture(true);wrongMarker.body.listStyle!.marker="square";
 assert.equal(await reviewPdfNativeAdvances(wrongMarker.source,wrongMarker.review,wrongMarker.refs,wrongMarker.children,wrongMarker.pairs,wrongMarker.design,fetcher),undefined);
 const edited=bulletFixture(true);edited.body.text+=" changed";
 assert.equal(await reviewPdfNativeAdvances(edited.source,edited.review,edited.refs,edited.children,edited.pairs,edited.design,fetcher),undefined);
});
test("single literal bullet source may use independently proved natural lexical compensation without a source continuation",async()=>{
 const f=bulletFixture(false),witness=await reviewPdfNativeAdvances(f.source,f.review,f.refs,f.children,[],f.design,fetcher);
 assert(witness);assert.equal(witness.rows.length,1);assert.equal(witness.rows[0].blockId,f.body.id);assert.equal(witness.rows[0].tokens.length,11);
});

test("source bold title witness independently verifies right cell and exact static source lexical paint",async()=>{
 const family="Noto Sans (2.004)",faceName="NotoSans-Bold",size=9.9626,face=await loadNativeAdvanceFace({family,weight:700,italic:false},fetcher);assert(face);
 const label="Elm Bay Example Services — Financial Analyst ",date="2016–2019";
 const originalRows:PdfFontEvidence["evidence"]["rows"]=[
  {sourceId:"h",page:1,kind:"paragraph",runs:[{text:"Fictional header"}]},
  {sourceId:"r",page:2,kind:"paragraph",runs:[{text:label}],observedFont:faceName},
  {sourceId:"date",page:2,kind:"paragraph",runs:[{text:date}]}
 ];
 const words=[["Elm",0,3,42.52,60.921],["Bay",4,7,63.5113,81.8924],["Example",8,15,84.4826,126.8537],["Services",16,24,129.444,170.0119],["—",25,26,172.6022,182.5648],["Financial",27,36,185.1551,229.987],["Analyst",37,44,232.5773,269.997]].map(([text,start,end,left,right])=>({text:text as string,start:start as number,end:end as number,leftPt:left as number,rightPt:right as number,widthPt:Number(right)-Number(left),faceName,sizePt:size,paintIndex:28}));
 const bbox:[number,number,number,number]=[42.52,66.5844,269.997,76.547];
 const source:PdfFontEvidence={evidence:{format:"pdf",rows:originalRows},pages:[
  {page:1,widthPt:595.28,heightPt:841.89,rotation:0,rows:[{sourceId:"h",bbox:[42.52,35,100,45],measuredSizePt:10}]},
  {page:2,widthPt:595.28,heightPt:841.89,rotation:0,rows:[{sourceId:"r",bbox,measuredSizePt:size},{sourceId:"date",bbox:[504.059,66.5844,552.757,76.547],measuredSizePt:size}]}
 ],warnings:[],observedFaceNames:{r:faceName},visualEvidence:{pages:[],rows:{r:[{text:label,start:0,end:label.length,bbox,faceName,sizePt:size,paintIndex:28}]},lexicalWords:{r:words},rowFontResources:{r:"2:font"},fontResources:{"2:font":{page:2,resourceId:"font",faceName,version:{version:"2.004",headRevisionFixed:131334,evidence:"converted-sfnt-name-head"},glyphWidths:[...new Set([...label].filter(c=>c!==" "))].sort().map(unicode=>({unicode,widthEm:face.font.glyphForCodePoint(unicode.codePointAt(0)!).advanceWidth/face.font.unitsPerEm}))}}}};
 const review={format:"pdf" as const,rows:[originalRows[0],{...originalRows[1],kind:"role" as const,date:{text:date,basis:"separate-right-aligned-cell" as const}}]};
 const stage=stageImport(review),header=stage.children[0],role=stage.children[1];assert(role?.type==="role");
 role.typography={font:family,weight:700,size,italic:false,letterSpacing:0};
 const design={font:family,paper:"A4" as const,margin:15,align:"left" as const,flowPlan:[{mode:"single" as const,blocks:[header.id],newPage:false},{mode:"single" as const,blocks:[role.id],newPage:true}]};
 const run=()=>reviewPdfNativeAdvances(source,review,stage.provenance,stage.children,[],design,fetcher);
 const witness=await run();assert(witness);assert.equal(witness.titleRows?.length,1);assert.equal(witness.rows.length,0);
 assert(applicableNativeAdvanceWitnesses({children:stage.children,design:{...design,nativeAdvanceWitnesses:witness}}));
 source.pages[1].rows[1].bbox[3]+=1;assert.equal(await run(),undefined);
 source.pages[1].rows[1].bbox[3]-=1;source.visualEvidence!.lexicalWords!.r[0].paintIndex=29;assert.equal(await run(),undefined);
});

test("browser lexical correction derives only small positive literal source blanks and does not rewrite canonical content",async()=>{
 const f=fixture(),w=await reviewPdfNativeAdvances(f.source,f.review,f.refs,f.children,f.pairs,f.design,fetcher);assert(w);
 const node=f.children[0],row=w.rows[0],{modelSourceLexicalPreview,sourceLexicalPreviewKey}=await import("./pdf-source-lexical-preview.ts");
 const text=node.text,sourceWidths=new Map(row.tokens.map(t=>[text.slice(t.start,t.end-1),t.sourceWidthPt]));
 const nominalSpace=pinned.font.layout(" ").positions.reduce((n,p)=>n+p.xAdvance,0)/pinned.font.unitsPerEm*row.sizePt;
 // Use synthetic measurements in this pure test; actual loaded Range
 // geometry is separately observed by the real transfer browser.
 const measure=(word:string)=>word===" "?nominalSpace-.004:sourceWidths.get(word)!-.055;
 // This source has one independently enlarged sentence gap. Without
 // explicitly retained source spacing the entire model must fail closed.
 assert.equal(modelSourceLexicalPreview(node,row,measure),undefined);
 const n=structuredClone(node),i=row.tokens.find(t=>Math.abs(t.sourceAdvancePt-t.sourceWidthPt-nominalSpace)>.15)!;
 assert(i);
 const {sliceInlineRuns,richTextForNode}=await import("../packages/domain/rich-text.ts");
 n.richText=[...sliceInlineRuns(richTextForNode(n),0,i.end-1),{text:" ",spacePt:i.sourceAdvancePt-i.sourceWidthPt},...sliceInlineRuns(richTextForNode(n),i.end,n.text.length)];
 const original=structuredClone(n),model=modelSourceLexicalPreview(n,row,measure);assert(model);
 assert.deepEqual(n,original);assert.equal(model.runs.map(r=>r.text).join(""),n.text);assert(model.offsets.size>15);
 assert.equal(modelSourceLexicalPreview(n,row,word=>measure(word)+.2),undefined);
 const edited=structuredClone(n);edited.richText![0].href="https://example.test";assert.equal(modelSourceLexicalPreview(edited,row,measure),undefined);
 const invalid=structuredClone(row);invalid.tokens[0].sourceAdvancePt+=.4;assert.equal(modelSourceLexicalPreview(n,invalid,measure),undefined);
 const old={children:f.children,design:{...f.design,nativeAdvanceWitnesses:w}};assert.equal(sourceLexicalPreviewKey(old),"");
 assert(applicableNativeAdvanceWitnesses({...old,design:{...old.design,nativeAdvanceWitnesses:{...w,sourcePreview:true}}}));
 assert.equal(applicableNativeAdvanceWitnesses({...old,design:{...old.design,nativeAdvanceWitnesses:{...w,basis:"reviewed-adopted-font",sourcePreview:true}}}),undefined);
});

test("source lexical preview projection preserves only exact single-region visible consent and strips stale selected exports",async()=>{
 const f=fixture(),flowPlan=[{mode:"single" as const,blocks:f.children.map(n=>n.id),newPage:false}],design={...f.design,flowPlan};
 const w=await reviewPdfNativeAdvances(f.source,f.review,f.refs,f.children,f.pairs,design,fetcher);assert(w);
 const {sourceLexicalPreviewWitness}=await import("../packages/domain/flow-layout.ts"),{selectResumeExport}=await import("../packages/domain/export-selection.ts");
 const draft={id:"fixture",folderId:"folder",name:"Fictional",revision:1,children:f.children,design:{...design,nativeAdvanceWitnesses:{...w,sourcePreview:true as const}}};
 const picked=sourceLexicalPreviewWitness(draft);assert(picked);assert.equal(picked.rows.length,w.rows.length);assert.equal(picked.titleRows,undefined);
 const opts={format:"pdf" as const,includeContact:true,includeLinks:true,includeImages:false};
 const selected=selectResumeExport(draft,opts).draft;assert(selected.design.nativeAdvanceWitnesses?.sourcePreview);
 assert.equal(selectResumeExport(draft,{...opts,paper:"A4"}).draft.design.nativeAdvanceWitnesses,undefined);
 const unreviewed=structuredClone(draft);delete (unreviewed.design.nativeAdvanceWitnesses as typeof w).sourcePreview;
 assert.equal(sourceLexicalPreviewWitness(unreviewed),undefined);
 const hidden=structuredClone(draft);(hidden.children[0] as import("../packages/domain/types.ts").ResumeNode).hidden=true;
 assert.equal(sourceLexicalPreviewWitness(hidden),undefined);
 const changed=structuredClone(draft);changed.children[0].text+=" edited";
 assert.equal(sourceLexicalPreviewWitness(changed),undefined);
 assert.equal(selectResumeExport(draft,{...opts,format:"latex"}).draft.design.nativeAdvanceWitnesses,undefined);
});
