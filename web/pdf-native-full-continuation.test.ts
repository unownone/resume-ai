import {test} from "node:test";
import assert from "node:assert/strict";
import {proveNativeFullContinuation} from "./pdf-native-full-continuation.ts";
import type {PdfFontEvidence} from "./pdf-font-review.ts";
function fixture(){
 const face="NotoSans-Regular",size=10,ids=["one","two","three"],terminal="end",rows:PdfFontEvidence["evidence"]["rows"]=[],geometry:PdfFontEvidence["pages"][number]["rows"]=[],spans:NonNullable<PdfFontEvidence["visualEvidence"]>["rows"]={},lexical:NonNullable<NonNullable<PdfFontEvidence["visualEvidence"]>["lexicalWords"]>={};
 for(const [i,id] of [...ids,terminal].entries()){
  const gap=[3.4,4.2,3.8,2.6][i],labels=["one","two","three","four","five","six"],value=labels.join(" "),end=i===3?220:360,baseline=100+12*i,width=(end-200-(labels.length-1)*gap)/labels.length;
  let x=200,offset=0;
  const words=labels.map((v,j)=>{const w={start:offset,end:offset+v.length,text:v,widthPt:width,leftPt:x,rightPt:x+width,faceName:face,sizePt:size,paintIndex:i+1};offset+=v.length+1;x+=width+gap;return w;});
  const bbox=[200,baseline-size,end,baseline] as [number,number,number,number];
  rows.push({sourceId:id,page:1,kind:"paragraph",runs:[{text:value}],observedFont:face});geometry.push({sourceId:id,bbox,measuredSizePt:size});
  spans[id]=[{text:value,start:0,end:value.length,bbox,faceName:face,sizePt:size,paintIndex:i+1,wordAdvances:words.slice(0,-1).map(w=>({offset:w.end,em:gap/size}))}];
  lexical[id]=words;
 }
 const source:PdfFontEvidence={evidence:{format:"pdf",rows},pages:[{page:1,widthPt:595,heightPt:842,rotation:0,rows:geometry}],warnings:[],observedFaceNames:Object.fromEntries(ids.map(id=>[id,face])),visualEvidence:{rows:spans,pages:[],lexicalWords:lexical}};
 return {source,ids,terminal,face,size};
}
test("native full continuation requires repeated both-edge and exact lexical source-word advance evidence",()=>{
 const {source,ids,terminal,face,size}=fixture();
 const proof=(s=source)=>proveNativeFullContinuation(s,ids,terminal,1,face,size);
 assert(proof());
 const bad=structuredClone(source);bad.pages[0].rows[2].bbox[2]-=.5;assert(!proof(bad));
 const missing=structuredClone(source);delete missing.visualEvidence!.lexicalWords!.two;assert(!proof(missing));
 const forged=structuredClone(source);forged.visualEvidence!.rows.one[0].wordAdvances![0].em+=.1;assert(!proof(forged));
 const shifted=structuredClone(source);shifted.visualEvidence!.lexicalWords!.two[2].leftPt+=.4;assert(!proof(shifted));
 const duplicate=structuredClone(source);duplicate.visualEvidence!.rows.one.push(duplicate.visualEvidence!.rows.one[0]);assert(!proof(duplicate));
 const same=structuredClone(source);for(const w of same.visualEvidence!.rows.end[0].wordAdvances!)w.em=.34;assert(!proof(same));
 assert(!proveNativeFullContinuation(source,ids.slice(0,2),terminal,1,face,size));
});
