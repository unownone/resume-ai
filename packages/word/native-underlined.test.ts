import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {unzipSync} from 'fflate';
import {encodeResumeDocx,prepareWordHistoricalEmbedding} from './export.ts';
import type {ResumeDraft} from '../domain/types.ts';
const alias='Noto Sans (2.004)';
const draft:ResumeDraft={id:'underline',folderId:'folder',name:'Fictional',revision:1,design:{font:alias,typography:{underlineLinks:false},flowPlan:[{mode:'single',blocks:['body'],newPage:false}]},children:[{id:'body',type:'paragraph',text:'Fictional link and underlined assessment evidence.',typography:{font:alias,weight:400,size:9.9626,lineHeight:1.2,letterSpacing:0},richText:[{text:'Fictional '},{text:'link',href:'https://example.test/evidence'},{text:' and '},{text:'underlined',underline:true},{text:' assessment evidence.'}]}]};
const fetcher=async(asset:string)=>new Response(Uint8Array.from(await readFile(new URL('../../public'+asset,import.meta.url))));
const xml=(bytes:Uint8Array)=>new TextDecoder().decode(unzipSync(bytes)['word/document.xml']);
test('reviewed historical homogeneous inline underline uses verified conservative glyph envelope, keeps link and editable run',async()=>{
 const opt=await prepareWordHistoricalEmbedding(draft,fetcher),ordinary=xml(encodeResumeDocx(draft).bytes),reviewed=xml(encodeResumeDocx(draft,opt).bytes);
 assert.match(ordinary,/w:lineRule="atLeast"/);assert.match(reviewed,/w:line="211" w:lineRule="auto"/);assert.match(reviewed,/<w:u w:val="single"\/>/);assert.match(reviewed,/<w:hyperlink/);
 assert.equal([...reviewed.matchAll(/<w:t xml:space="preserve">([^<]*)<\/w:t>/g)].map(m=>m[1]).join(''),draft.children[0].text);
 for(const mutate of [(d:ResumeDraft)=>{d.children[0].richText![3].strike=true;},(d:ResumeDraft)=>{d.children[0].richText![3].sizePt=14;},(d:ResumeDraft)=>{d.children[0].richText![3].italic=true;},(d:ResumeDraft)=>{d.design.typography!.underlineLinks=true;},(d:ResumeDraft)=>{d.children[0].typography!.underline=true;}]){
  const unsafe=structuredClone(draft);mutate(unsafe);const options=await prepareWordHistoricalEmbedding(unsafe,fetcher);
  assert.match(xml(encodeResumeDocx(unsafe,options).bytes),/w:lineRule="atLeast"/);
 }
});
