import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {unzipSync} from 'fflate';
import {encodeResumeDocx,prepareWordHistoricalEmbedding} from './export.ts';
import {nativeDisplayDocumentSha256,firstDisplayNodeSha256,applicableNativeAuthoredRegions,type NativeAuthoredRegions} from '../domain/flow-layout.ts';
import {selectResumeExport} from '../domain/export-selection.ts';
import {reviewedNativeAuthoredRegion} from './native-leading.ts';
import type {ResumeDraft,ResumeNode} from '../domain/types.ts';
const font='Noto Sans (2.004)',size=9.9626;
const body=(id:string,text:string,spaceBefore:number):ResumeNode=>({id,type:'paragraph',text,typography:{font,size,weight:400,letterSpacing:0,lineHeight:1.2,spaceBefore}});
const a=body('a','Fictional review evidence',5.96),b=body('b','Second authored source row',2),c=body('c','Unsupported decorated row',2);c.richText=[{text:c.text,underline:true}];
const heading:ResumeNode={id:'heading',type:'section',text:'Experience',typography:{font,size:11.9552,weight:700,letterSpacing:0},dividerAfter:{color:'#175b83',widthPt:.5479,gapPt:8.56},children:[a,b,c]};
const base:ResumeDraft={id:'region',name:'Fictional',revision:1,folderId:'folder',children:[body('first','First page evidence',0),heading],design:{font,paper:'A4',flowPlan:[{mode:'single',newPage:false,blocks:['first']},{mode:'single',newPage:true,blocks:['heading']}]}};
const witness:NativeAuthoredRegions={basis:'literal-tex-region',documentSha256:nativeDisplayDocumentSha256(base.design,base.children),groups:[{segment:1,anchorId:heading.id,anchorSha256:firstDisplayNodeSha256(heading),rows:[{blockId:a.id,blockSha256:firstDisplayNodeSha256(a),lineCount:1,sourcePitchPt:26.8992,basis:'literal-section-exit',sourceLineHeight:1.2},{blockId:b.id,blockSha256:firstDisplayNodeSha256(b),lineCount:1,sourcePitchPt:13.9477,basis:'literal-paragraph',sourceLineHeight:1.2}]}]};
const draft={...base,design:{...base.design,nativeAuthoredRegions:witness}};
const fetcher=async(asset:string)=>new Response(Uint8Array.from(await readFile(new URL('../../public'+asset,import.meta.url))));
const xml=(bytes:Uint8Array)=>new TextDecoder().decode(unzipSync(bytes)['word/document.xml']);
test('authored regional witness requires exact adjacent selected structure and applies bounded native auto intervals only',async()=>{
 assert(applicableNativeAuthoredRegions(draft));const no=xml(encodeResumeDocx(draft).bytes);assert.doesNotMatch(no,/w:before="99"/);
 const opt=await prepareWordHistoricalEmbedding(draft,fetcher),out=encodeResumeDocx(draft,opt),word=xml(out.bytes);
 assert(out.warnings.some(w=>w.includes('Reviewed literal source region intervals')));assert.match(word,/w:before="99" w:after="0" w:line="211" w:lineRule="auto"/);assert.match(word,/w:before="39" w:after="0" w:line="211" w:lineRule="auto"/);assert.doesNotMatch(word,/w:lineRule="exact"/);
 for(const mutate of [(d:typeof draft)=>{d.children[1].children![0].text+=' edited';},(d:typeof draft)=>{d.design.nativeAuthoredRegions.groups[0].rows.reverse();},(d:typeof draft)=>{d.design.nativeAuthoredRegions.groups[0].segment=0;},(d:typeof draft)=>{d.children[1].children![0].hidden=true;},(d:typeof draft)=>{d.design.margin=18;}]){
  const bad=structuredClone(draft);mutate(bad);assert.equal(applicableNativeAuthoredRegions(bad),undefined);
 }
 const bad=structuredClone(draft);bad.design.nativeAuthoredRegions.groups[0].rows[1].sourcePitchPt=6;assert(!encodeResumeDocx(bad,opt).warnings.some(w=>w.includes('Reviewed literal source region intervals')));
 for(const format of ['pdf','latex'] as const)assert.equal(selectResumeExport(draft,{format,includeContact:true,includeImages:true,includeLinks:true}).draft.design.nativeAuthoredRegions,undefined);
 assert.equal(selectResumeExport(draft,{format:'docx',sectionIds:[],includeContact:true,includeImages:true,includeLinks:true}).draft.design.nativeAuthoredRegions,undefined);
});

test('reviewed multiline authored region balances only legal native twip quantization without forcing source lines',()=>{
 const prose='Fictional source paragraph with enough repeated words to naturally wrap in the independently reviewed page. This is an ordinary semantic paragraph with no fixed breaks.';
 const children=Array.from({length:8},(_,i)=>body('row'+i,prose+' '+i,i===0?5.96:2));
 const root={...heading,children},group:NativeAuthoredRegions['groups'][number]={segment:1,anchorId:root.id,anchorSha256:firstDisplayNodeSha256(root),rows:children.map((n,i)=>({blockId:n.id,blockSha256:firstDisplayNodeSha256(n),lineCount:2,sourcePitchPt:i===0?26.8992:13.9477,basis:i===0?'literal-section-exit':'literal-paragraph',sourceLineHeight:1.2}))};
 const result=reviewedNativeAuthoredRegion(group,[root],base.design,500,true);
 assert(result);assert.equal(result.size,children.length);
 const ratios=[...result.values()].map(r=>r.line);
 assert(ratios.every(r=>r===210||r===211));assert(ratios.includes(210));assert(ratios.includes(211));
 // Check the native physical unit model independently: quantize each
 // selected static face ascender/descender and ordinary before gap.
 const q=(x:number)=>Math.round(x*20)/20,box=(line:number,size:number)=>[q(size*1.069*line/240),q(size*.293*line/240)] as const;
 const residual=(plan:Map<string,{line:number;beforePt:number}>)=>{
   let prior=box(207,12)[1],border=.5+9,error=0,largest=0;
   for(const r of group.rows){const n=plan.get(r.blockId)!;const [above,below]=box(n.line,10);
    error+=prior+border+n.beforePt+above-r.sourcePitchPt;largest=Math.max(largest,Math.abs(error));
    error+=(r.lineCount-1)*(above+below-size*1.2);largest=Math.max(largest,Math.abs(error));prior=below;border=0;
   }
   return {error,largest};
 };
 const nominal=new Map(children.map((n,i)=>[n.id,{line:211,beforePt:i===0?4.95:1.95}]));
 const balanced=residual(result),old=residual(nominal);
 assert(Math.abs(balanced.error)<=Math.abs(old.error));assert(balanced.largest<old.largest);assert(balanced.largest<.15);
 for(const r of result.values())assert(r.beforePt>0&&r.beforePt<=12);
 assert.equal(reviewedNativeAuthoredRegion(group,[root],base.design,500,false),undefined);
 const invalid=structuredClone(group);invalid.rows[3].sourcePitchPt=6;assert.equal(reviewedNativeAuthoredRegion(invalid,[root],base.design,500,true),undefined);
});

test('receiver interval search requires complete reviewed terminal row and retains legal editable bounds',()=>{
 const prose='Fictional source paragraph with enough repeated words to naturally wrap in the independently reviewed page. This is an ordinary semantic paragraph with no fixed breaks.';
 const children=Array.from({length:12},(_,i)=>body('row'+i,prose+' '+i,i===0?5.96:2));
 const root={...heading,children},group:NativeAuthoredRegions['groups'][number]={segment:1,anchorId:root.id,anchorSha256:firstDisplayNodeSha256(root),rows:children.map((n,i)=>({blockId:n.id,blockSha256:firstDisplayNodeSha256(n),lineCount:2,sourcePitchPt:i===0?26.8992:13.9477,basis:i===0?'literal-section-exit':'literal-paragraph',sourceLineHeight:1.2}))};
 const baseline=reviewedNativeAuthoredRegion(group,[root],base.design,500,true);assert(baseline);
 const terminal={previewLineCount:2 as const,row:{...group.rows.at(-1)!,basis:"literal-section-exit" as const}};
 group.rows[group.rows.length-1]=terminal.row;
 const incomplete={...group,terminalMarked:{...terminal,row:{...terminal.row,blockId:'not-in-source-rows'}}};
 assert.deepEqual(reviewedNativeAuthoredRegion(incomplete,[root],base.design,500,true),baseline);
 const selected=reviewedNativeAuthoredRegion({...group,terminalMarked:terminal},[root],base.design,500,true);assert(selected);
 assert.equal(selected.size,group.rows.length);
 const q=(x:number)=>Math.round(x*20)/20;
 const models=[
  (l:number,size:number)=>[size*1.069*l/240,size*.293*l/240],
  (l:number,size:number)=>[q(size*1.069*l/240),q(size*.293*l/240)],
  (l:number,size:number)=>{const ratio=Math.round(Math.round(l*127/72)*100/Math.round(240*127/72))/100;return [q(size*1.069*ratio),q(size*.293*ratio)];},
 ];
 for(const [i,box] of models.entries()){
  const residual=(plan:Map<string,{line:number;beforePt:number}>)=>{
   let prior=box(207,12)[1],border=9.5,error=0,peak=0;
   for(const r of group.rows){const n=plan.get(r.blockId)!;const [a,b]=box(n.line,10);
    error+=prior+border+n.beforePt+a-r.sourcePitchPt;peak=Math.max(peak,Math.abs(error));
    error+=(r.lineCount-1)*(a+b-size*1.2);peak=Math.max(peak,Math.abs(error));prior=b;border=0;
   }return {error,peak};
  };
  const old=residual(baseline),next=residual(selected),slack=i===2?0:.05;
  assert(next.peak<=old.peak+slack+1e-6);assert(Math.abs(next.error)<=Math.abs(old.error)+slack+1e-6);
 }
 for(const r of selected.values()){assert(r.line===210||r.line===211);assert(r.beforePt>0&&r.beforePt<=12);}
});

test('open terminal entry carries only independent first baseline and rejects a stored closure or stale endpoint',()=>{
 const clone=structuredClone(base),root=clone.children[1],terminalHeading={...heading,id:'terminal-heading',typography:{...heading.typography,spaceBefore:4.73},children:[] as ResumeNode[]},end=body('terminal','Fictional linked terminal text',5.96);
 end.richText=[{text:'Fictional linked terminal text',href:'https://example.invalid/notebook',underline:true}];
 clone.design.typography={underlineLinks:false};terminalHeading.children=[end];root.children=[a,b,terminalHeading];
 const g={...witness.groups[0],anchorSha256:firstDisplayNodeSha256(root),rows:[...witness.groups[0].rows,{blockId:terminalHeading.id,blockSha256:firstDisplayNodeSha256(terminalHeading),lineCount:1,sourcePitchPt:18.929,basis:'literal-section-entry' as const}],terminalEntry:{blockId:end.id,blockSha256:firstDisplayNodeSha256(end),sourcePitchPt:26.8992,basis:'literal-section-exit' as const,sourceLineHeight:1.2}};
 clone.design.nativeAuthoredRegions={...witness,documentSha256:nativeDisplayDocumentSha256(clone.design,clone.children),groups:[g]};
 assert(applicableNativeAuthoredRegions(clone));
 const result=reviewedNativeAuthoredRegion(g,[root],clone.design,500,true);assert(result);assert(result.has(end.id));
 for(const mutate of [(d:typeof clone)=>{Object.assign(d.design.nativeAuthoredRegions!.groups[0].terminalEntry!,{lineCount:3});},(d:typeof clone)=>{d.design.nativeAuthoredRegions!.groups[0].terminalEntry!.sourcePitchPt=60;},(d:typeof clone)=>{d.children[1].children![2].children![0].text+=' edited';},(d:typeof clone)=>{d.design.nativeAuthoredRegions!.groups[0].rows.pop();}]){
  const bad=structuredClone(clone);mutate(bad);assert.equal(applicableNativeAuthoredRegions(bad),undefined);
 }
 for(const format of ['pdf','latex'] as const)assert.equal(selectResumeExport(clone,{format,includeContact:true,includeImages:true,includeLinks:true}).draft.design.nativeAuthoredRegions,undefined);
});
