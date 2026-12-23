import test from "node:test";
import assert from "node:assert/strict";
import type {ResumeNode} from "../packages/domain/types.ts";
import type {PdfEvidence} from "./pdf-import-evidence.ts";
import {verifiedBorderlessLinks,proposePdfNoLinkUnderline} from "./pdf-link-decoration-review.ts";
const link={subtype:"Link",url:"https://example.test/a",rect:[19,99,61,110],borderStyle:{width:0},annotationFlags:0,rotation:0,hasAppearance:false};
const seg={text:"Portfolio",fontId:"a",size:10,x:20,y:100,endX:60};
const convert=(x:number,y:number)=>[x,200-y];
test("borderless evidence requires exact single annotation glyph geometry and rejects hidden, appearance, overprint and uncertain metadata",()=>{
 assert.deepEqual(verifiedBorderlessLinks([link],[seg],convert,0),[{href:link.url,text:seg.text,bbox:[19,90,61,101]}]);
 for(const invalid of [{annotationFlags:2},{borderStyle:{width:1}},{hasAppearance:true},{rotation:90},{quadPoints:[1]},{oc:"some-layer"},{rect:[10,99,100,110]}])assert.equal(verifiedBorderlessLinks([{...link,...invalid}],[seg],convert,0),undefined);
 assert.equal(verifiedBorderlessLinks([link],[seg,{...seg,fontId:"b"}],convert,0),undefined);
 assert.equal(verifiedBorderlessLinks([link,{subtype:"Text"}],[seg],convert,0),undefined);
});
test("only complete reviewed source links with no nearby page ink can opt into no underline",()=>{
 const source:PdfEvidence={evidence:{format:"pdf",rows:[{sourceId:"r",kind:"paragraph",page:1,runs:[{text:seg.text,link:{href:link.url,evidence:"exact-annotation-span"}}]}]},pages:[{page:1,widthPt:200,heightPt:200,rotation:0,rows:[{sourceId:"r",bbox:[20,90,60,100]}]}],warnings:[],visualEvidence:{rows:{},pages:[{page:1,complete:true,verifiedBorderlessLinks:verifiedBorderlessLinks([link],[seg],convert,0),elements:[{kind:"rule",bbox:[20,115,180,115],strokeWidthPt:.5,color:"#000000"}]}]}};
 const node:ResumeNode={id:"a",type:"paragraph",text:seg.text,richText:[{text:seg.text,href:link.url}]};
 assert.deepEqual(proposePdfNoLinkUnderline(source,source.evidence,[node]),{count:1,underlineLinks:false});
 assert.equal(proposePdfNoLinkUnderline(source,source.evidence,[{...node,richText:[{...node.richText![0],underline:true}]}]),undefined);
 assert.equal(proposePdfNoLinkUnderline(source,source.evidence,[{...node,hidden:true}]),undefined);
 source.visualEvidence!.pages[0].complete=false;
 assert.equal(proposePdfNoLinkUnderline(source,source.evidence,[node]),undefined);
 source.visualEvidence!.pages[0].complete=true;
 source.visualEvidence!.pages[0].elements.push({kind:"rule",bbox:[20,101,60,101],strokeWidthPt:.5,color:"#000000"});
 assert.equal(proposePdfNoLinkUnderline(source,source.evidence,[node]),undefined);
});
