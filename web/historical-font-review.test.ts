import test from "node:test";
import assert from "node:assert/strict";
import registry from "../packages/fonts/source-font-versions.json" with {type:"json"};
import type {SourceFontFaceVersion} from "../packages/fonts/source-font-version.ts";
import {proposePdfHistoricalSourceRows,applyReviewedHistoricalProposals,applyExplicitTexHistoricalVersion,resolvePdfReviewedFace} from "./historical-font-review.ts";
import type {PdfFontEvidence,proposePdfFonts} from "./pdf-font-review.ts";
import type {ResumeNode} from "../packages/domain/types.ts";
import type {TexTypographyProposal} from "./tex-typography-review.ts";
const alias="Noto Sans (2.004)";
const names=["NotoSans-Bold","NotoSans-Italic"];
const old=(name:string):SourceFontFaceVersion=>registry.records.find(f=>f.version==="2.004"&&f.postScript===name)!;
const make=(name:string,id:string,chars:string)=>{
 const f=old(name);
 return {page:1,resourceId:id,faceName:name,version:{version:f.version,headRevisionFixed:f.headRevisionFixed,evidence:"converted-sfnt-name-head" as const},
 glyphWidths:[...new Set(chars)].sort().map(unicode=>({unicode,widthEm:f.widths[String(unicode.codePointAt(0)!)]!/f.unitsPerEm}))};
};
const row=(sourceId:string,observedFont:string,text:string)=>({sourceId,page:1,kind:"paragraph" as const,runs:[{text}],observedFont});
const source:PdfFontEvidence={evidence:{format:"pdf",rows:[row("a",names[0],"Heading sample"),row("b",names[0],"Continued source"),row("c",names[1],"2020–2025")]},pages:[],warnings:[],
 visualEvidence:{pages:[],rows:{},fontResources:{"1:bold":make(names[0],"bold","ailmnrbcdh"),"1:italic":make(names[1],"italic","012345")},rowFontResources:{a:"1:bold",b:"1:bold",c:"1:italic"}}};
const base:ReturnType<typeof proposePdfFonts>=[{sourceId:"a",blockId:"heading",name:names[0],face:{font:"Noto Sans",weight:700,italic:false}},{sourceId:"c",blockId:"date",name:names[1],face:{font:"Noto Sans",weight:400,italic:true}}];
const children:ResumeNode[]=[{id:"heading",type:"paragraph",text:"Heading sample"},{id:"date",type:"paragraph",text:"2020–2025"}];
test("only corroborated source resources propose historical alias; explicit approval remains separate",()=>{
 const proposals=proposePdfHistoricalSourceRows(source,base,[],children);
 assert.equal(proposals.length,1);assert.equal(proposals[0].familyKey,alias);assert.equal(proposals[0].blockId,"heading");
 assert.deepEqual(applyReviewedHistoricalProposals(base,proposals,false),base);
 const accepted=applyReviewedHistoricalProposals(base,proposals,true);
 assert.equal(accepted[0].face.font,alias);assert.equal(accepted[1].face.font,"Noto Sans");
 const explicit=applyReviewedHistoricalProposals(base,proposals,false,alias);
 assert(explicit.every(p=>p.face.font===alias));assert(explicit[1].face.italic);
 assert.equal(resolvePdfReviewedFace(source,["a"],names[0],alias)?.font,alias);
 assert.equal(resolvePdfReviewedFace(source,["c"],names[1],alias),undefined,"explicit substitution is not source-version evidence");
 assert.equal(resolvePdfReviewedFace(source,["c"],names[1],"Noto Sans")?.font,"Noto Sans");
});
test("joined rows require all original resources of the same version; malformed bindings and unreviewed inherited descendants do not qualify",()=>{
 const pair={firstSourceId:"a",nextSourceId:"b",page:1};
 assert.equal(proposePdfHistoricalSourceRows(source,base,[pair],children).length,1);
 const bad=structuredClone(source);delete bad.visualEvidence!.rowFontResources!.b;
 assert.equal(proposePdfHistoricalSourceRows(bad,base,[pair],children).length,0);
 assert.equal(resolvePdfReviewedFace(bad,["a","b"],names[0],alias),undefined);
 const altered=structuredClone(source);altered.visualEvidence!.rowFontResources!.a="1:italic";
 assert.equal(proposePdfHistoricalSourceRows(altered,base,[],children).length,0);
 const inherited:ResumeNode[]=[{id:"heading",type:"section",text:"Heading sample",children:[{id:"unknown",type:"paragraph",text:"Unknown source font"}]}];
 assert.equal(proposePdfHistoricalSourceRows(source,base,[],inherited).length,0);
});
test("raw TeX declaration requires explicit choice and does not mutate any other family or source markup",()=>{
 const p:TexTypographyProposal={rows:[{sourceId:"a",blockId:"heading",typography:{font:"Noto Sans",size:12,weight:700}},{sourceId:"b",blockId:"other",typography:{font:"Inter",size:10,weight:400}}],gaps:[],pitches:[],dividers:[],design:{font:"Noto Sans"},date:{font:"Noto Sans",size:10,italic:true}};
 assert.deepEqual(applyExplicitTexHistoricalVersion(p,""),p);
 const got=applyExplicitTexHistoricalVersion(p,alias);
 assert.equal(got.design.font,alias);assert.equal(got.rows[0].typography.font,alias);assert.equal(got.rows[1].typography.font,"Inter");assert.equal(got.date?.font,alias);assert.equal(p.design.font,"Noto Sans");
});

test("canonical evidence may omit font while independently attributed source face is exact; conflicting observations reject",()=>{
 const attributed=structuredClone(source);
 attributed.observedFaceNames={a:names[0],b:names[0],c:names[1]};
 for(const row of attributed.evidence.rows)delete row.observedFont;
 assert.equal(proposePdfHistoricalSourceRows(attributed,base,[],children).length,1);
 assert.equal(resolvePdfReviewedFace(attributed,["a","b"],names[0],alias)?.font,alias);
 attributed.evidence.rows[0].observedFont=names[1];
 assert.equal(proposePdfHistoricalSourceRows(attributed,base,[],children).length,0);
 assert.equal(resolvePdfReviewedFace(attributed,["a"],names[0],alias),undefined);
 delete attributed.evidence.rows[0].observedFont;
 delete attributed.observedFaceNames.a;
 assert.equal(resolvePdfReviewedFace(attributed,["a"],names[0],alias),undefined);
});
