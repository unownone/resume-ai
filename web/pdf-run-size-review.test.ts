import {applyExplicitHistoricalMixedRows} from "./pdf-mixed-historical-review.ts";
import test from 'node:test';import assert from 'node:assert/strict';import type {PdfEvidence} from './pdf-import-evidence.ts';import {stageImport} from '../server/import-evidence.ts';import {proposePdfRunSizes,applyPdfRunSizes} from './pdf-run-size-review.ts';
const source:PdfEvidence={evidence:{format:'pdf',rows:[{sourceId:'r',page:1,kind:'paragraph',runs:[{text:'Body.'},{text:' '},{text:'Heading',link:{href:'https://example.test',evidence:'exact-annotation-span'}}]}]},pages:[{page:1,widthPt:612,heightPt:792,rotation:0,rows:[{sourceId:'r',bbox:[20,88,105,100]}]}],warnings:[],visualEvidence:{pages:[],rows:{r:[{text:'Body.',start:0,end:5,bbox:[20,90,50,100],sizePt:10,faceName:'NotoSans-Regular',paintIndex:1},{text:'Heading',start:6,end:13,bbox:[54,88,105,100],sizePt:12,faceName:'NotoSans-Bold',paintIndex:2}]}}};
test('exact independently painted mixed-size runs preserve one inline row and exact link; no source split',()=>{
 const st=stageImport(source.evidence),p=()=>proposePdfRunSizes(source,source.evidence,st.provenance,st.children);
 const proof=p();assert.equal(proof.length,1);assert.equal(proof[0].baseSizePt,10);assert.deepEqual(proof[0].sizes,[{index:0,sizePt:10},{index:2,sizePt:12}]);
 const updated=applyPdfRunSizes(st.children,proof)[0];assert.equal(updated.text,'Body. Heading');assert.equal(updated.typography?.size,10);assert.deepEqual(updated.richText,[{text:'Body.',sizePt:10},{text:' '},{text:'Heading',href:'https://example.test',sizePt:12}]);
 source.visualEvidence!.rows.r[1].bbox[3]=100.1;assert.deepEqual(p(),[]);source.visualEvidence!.rows.r[1].bbox[3]=100;source.visualEvidence!.rows.r[1].paintIndex=undefined;assert.deepEqual(p(),[]);
});

test("explicit historical mixed-size transport verifies actual sizes and all styles",()=>{
 const src=structuredClone(source);src.visualEvidence!.rows.r[1].paintIndex=2;src.visualEvidence!.rows.r[1].faceName="NotoSans-Regular";
 const st=stageImport(src.evidence),sizes=proposePdfRunSizes(src,src.evidence,st.provenance,st.children),styled=applyPdfRunSizes(st.children,sizes);
 styled[0].typography={...styled[0].typography,font:"Noto Sans",weight:400,italic:false};
 const apply=()=>applyExplicitHistoricalMixedRows(src,src.evidence,st.provenance,st.children,styled,[],sizes,"Noto Sans (2.004)")[0];
 assert.equal(apply().typography?.font,"Noto Sans (2.004)");styled[0].richText![2].sizePt=11;
 assert.equal(apply().typography?.font,"Noto Sans");
});
