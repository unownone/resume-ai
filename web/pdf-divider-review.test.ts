import test from "node:test";import assert from "node:assert/strict";
import type {PdfFontEvidence} from "./pdf-font-review.ts";import type {ResumeNode} from "../packages/domain/types.ts";
import {proposePdfDividers} from "./pdf-divider-review.ts";
const source:PdfFontEvidence={evidence:{format:"pdf",rows:[{sourceId:"h",page:1,kind:"paragraph",runs:[{text:"Summary"}]},{sourceId:"b",page:1,kind:"paragraph",runs:[{text:"Body"}]}]},pages:[{page:1,widthPt:612,heightPt:792,rotation:0,rows:[{sourceId:"h",bbox:[44,90,110,102],measuredSizePt:12},{sourceId:"b",bbox:[44,119,400,129],measuredSizePt:10}]}],warnings:[],observedFaceNames:{h:"Inter-Bold"},visualEvidence:{rows:{},pages:[{page:1,complete:true,elements:[{kind:"rule",bbox:[44,114,568,114],strokeWidthPt:.548,color:"#175b83"}]}]}};
const nodes:ResumeNode[]=[{id:"h",type:"paragraph",text:"Summary",typography:{font:"Inter",size:12,weight:700}},{id:"b",type:"paragraph",text:"Body"}];
const provenance=[{sourceId:"h",blockId:"h",page:1},{sourceId:"b",blockId:"b",page:1}];
const design={paper:"Letter" as const,marginLeft:44*25.4/72,marginRight:44*25.4/72};
test("full-width independently aligned source rule maps to a unique reviewed heading, not absolute coordinates",()=>{
 const proof=()=>proposePdfDividers(source,source.evidence,provenance,nodes,design);
 assert.deepEqual(proof(),[{sourceId:"h",blockId:"h",page:1,color:"#175b83",widthPt:.548,baselineDistancePt:12}]);
 assert.deepEqual(proposePdfDividers(source,source.evidence,provenance,nodes,{...design,marginLeft:30}),[]);
 const element=source.visualEvidence!.pages[0].elements[0];element.bbox[2]=400;assert.deepEqual(proof(),[]);element.bbox[2]=568;
 source.visualEvidence!.pages[0].complete=false;assert.deepEqual(proof(),[]);source.visualEvidence!.pages[0].complete=true;
 nodes[0].typography!.weight=400;assert.deepEqual(proof(),[]);nodes[0].typography!.weight=700;
 source.visualEvidence!.pages[0].elements.push({...element});assert.deepEqual(proof(),[]);
});
import {measurePdfDividers,applyPdfDividers} from './pdf-divider-review.ts';
test('measured normal flow divider gap uses actual candidate baseline and rejects unsafe fit',()=>{
 const p={blockId:"h",sourceId:"h",page:1,color:"#175b83",widthPt:.548,baselineDistancePt:12};
 const metric={id:"h",top:90,height:15,baseline:102,marginBefore:0};
 const m=measurePdfDividers([p],[metric]);assert.deepEqual(m[0].divider,{color:"#175b83",widthPt:.548,gapPt:8.726});
 assert.deepEqual(applyPdfDividers(nodes,m)[0].dividerAfter,m[0].divider);
 assert.deepEqual(measurePdfDividers([p],[{...metric,height:30}]),[]);
 assert.deepEqual(measurePdfDividers([p],[{...metric,baseline:106}]),[]);
 assert.deepEqual(measurePdfDividers([p],[metric,metric]),[]);
});
