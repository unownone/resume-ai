import test from "node:test";
import assert from "node:assert/strict";
import {suggestPdfRoles} from "./pdf-role-suggestions.ts";
const rows=[["Alex Taylor",24,68],["Projects",16,113],["Built dependable software.",12,133],
  ["Supported platform teams.",12,149],["Documented experiments.",12,165],
  ["Education",16,201],["Studied computing.",12,221],["Tutored student teams.",12,237],["Contributed to research.",12,253]];
function fixture(overrides={}) {
  const raw=rows.map(([text],i)=>({sourceId:"row-"+i,page:1,kind:"paragraph",runs:[{text}]}));
  const source={evidence:{format:"pdf",rows:raw},warnings:[],pages:[{page:1,rotation:0,widthPt:595,heightPt:842,
    rows:rows.map(([,size,y],i)=>({sourceId:raw[i].sourceId,bbox:[36,y-size,189,y],measuredSizePt:size})),...overrides}]};
  return {source,bindings:raw.map((r,i)=>({sourceId:r.sourceId,blockId:"saved-"+i,page:1}))};
}
test("one-column signal is advisory and bound to exact staged rows",()=>{
 const {source,bindings}=fixture(), original=structuredClone(source);
 const found=suggestPdfRoles(source,bindings);
 assert.deepEqual(found.suggestions.map(x=>[x.role,x.blockId]),[["header","saved-0"],["section","saved-1"],["section","saved-5"]]);
 assert.deepEqual(source,original);
});
test("flat sizes, competing title-sized rows, rotated pages and ambiguous gutters don't invent roles",()=>{
 const {source,bindings}=fixture();
 for(const row of source.pages[0].rows)row.measuredSizePt=12;
 assert.deepEqual(suggestPdfRoles(source,bindings).suggestions,[]);
 const competing=fixture().source;competing.pages[0].rows[5].measuredSizePt=24;
 assert.deepEqual(suggestPdfRoles(competing,bindings).suggestions,[]);
 const multi=fixture().source;multi.warnings.push({page:1,code:"multi_column_reading_order_requires_review"});
 assert.deepEqual(suggestPdfRoles(multi,bindings).suggestions,[]);
 const rotated=fixture({rotation:90}).source;
 assert.deepEqual(suggestPdfRoles(rotated,bindings).suggestions,[]);
});
test("stale or duplicate mappings and date-shaped text do not get a suggestion",()=>{
 const {source,bindings}=fixture();
 source.evidence.rows[5].runs[0].text="2020–2024";
 assert.deepEqual(suggestPdfRoles(source,[bindings[0],bindings[0],...bindings.slice(1)]).suggestions,[]);
 assert.deepEqual(suggestPdfRoles(source,bindings.map(binding=>({...binding,page:2}))).suggestions,[]);
});
