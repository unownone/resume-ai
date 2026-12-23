import { test } from "node:test";
import assert from "node:assert/strict";
import { appendPdfPage, emptyPdfEvidence, type PdfEvidence } from "./pdf-import-evidence.ts";
import { attachPdfContinuation, detachPdfContinuation, proposePdfContinuations } from "./pdf-continuation-review.ts";
import { importEvidence, stageImport } from "../server/import-evidence.ts";
import { z } from "zod";

function sample(bullet = true): PdfEvidence {
  const out = emptyPdfEvidence();
  appendPdfPage(out, {
    number: 1, width: 612, height: 792, rotation: 0,
    items: [
      { str: (bullet ? "• " : "")+"A long fictional line with a link and a final phrase", transform:[10,0,0,10,44,700],width: 492,height: 10,fontName:"font1",hasEOL: true },
      { str: "continued text", transform:[10,0,0,10,bullet ? 54:44,688],width: 75,height: 10,fontName:"font1",hasEOL: true },
      { str: "Heading", transform:[12,0,0,12,44,660],width: 72,height: 12,fontName:"font1",hasEOL: true },
    ],
    annotations:[{subtype:"Link",url:"https://example.test/first?q=1&x=2",rect:[44,700,536,710]}, {subtype:"Link",url:"https://example.test/second#fragment",rect:[bullet?54:44,688,(bullet?54:44)+75,698]}],
    convert:(x,y)=>[x,792-y],
    fonts:new Map([["font1","Inter"]])
  });
  return out;
}
test("verified wide consecutive same-size wrapped row may be explicitly joined and exactly restored",()=>{
  for(const bullet of [true,false]){
    const source=sample(bullet),review=z.strictObject(importEvidence).parse(source.evidence);
    const original=JSON.stringify(review);
    const [pair]=proposePdfContinuations(source,review);
    assert.deepEqual(pair,{firstSourceId:"pdf-row-1",nextSourceId:"pdf-row-2",page:1});
    const next=attachPdfContinuation(source,review,pair);
    assert.equal(JSON.stringify(review),original);
    assert.deepEqual(next.rows[0].runs,[...review.rows[0].runs,{text:" "},...review.rows[1].runs]);
    const staged=stageImport(z.strictObject(importEvidence).parse(next));
    assert.equal(staged.children.length,2);
    assert.deepEqual(staged.children[0].richText?.flatMap(run=>run.href?[run.href]:[]),["https://example.test/first?q=1&x=2","https://example.test/second#fragment"]);
    assert.equal(staged.children[0].text,review.rows.slice(0,2).map(row=>row.runs.map(run=>run.text).join("")).join(" "));
    assert.deepEqual(proposePdfContinuations(source,next),[]);
    assert.deepEqual(detachPdfContinuation(source,next,pair),review);
  }
});
test("does not offer joins across ambiguous layout or altered source rows",()=>{
  const rejects:((s:PdfEvidence)=>void)[]=[
    s=>{s.pages[0].rotation=90},
    s=>{s.pages[0].rows[1].bbox[3]+=10},
    s=>{s.pages[0].rows[0].bbox[2]=260},
    s=>{s.pages[0].rows[1].bbox[0]=300},
    s=>{s.pages[0].rows[1].measuredSizePt=12},
    s=>{s.evidence.rows[1].runs[0].text="• Separate bullet"},
    s=>{s.evidence.rows[0].runs[0].text+="."},
    s=>{s.evidence.rows[0].runs[0].text+="-" },
    s=>{s.evidence.rows[1].runs[0].text="New Heading"},
    s=>{s.pages[0].rows.push({sourceId:"other",bbox:[540,82,590,92],measuredSizePt:10})},
    s=>{s.evidence.rows[1].page=2},
  ];
  for(const reject of rejects){
    const source=sample();reject(source);
    assert.deepEqual(proposePdfContinuations(source,z.strictObject(importEvidence).parse(source.evidence)),[]);
  }
  const source=sample(), reviewed=z.strictObject(importEvidence).parse(source.evidence),[pair]=proposePdfContinuations(source,reviewed);
  reviewed.rows[0].runs[0].link!.href="https://example.test/revised";
  assert.deepEqual(proposePdfContinuations(source,reviewed),[]);
  assert.throws(()=>attachPdfContinuation(source,reviewed,pair));
});

test("proven same-column continuation tolerates aligned ink in other region but needs repeated pitch and exact replay",()=>{
 const raw=[
  ["head",40,40,350,55,"Header"],
  ["l1",40,100,140,110,"Side one"],["l2",40,112,130,122,"Side two"],["l3",40,155,145,165,"Side three"],
  ["r1",170,100,550,110,"• A long body line filling the proven right region;"],
  ["r2",180,112,380,122,"continued body text"],
  ["r3",170,142,550,152,"Another body line that fills this entire region"],
  ["r4",170,154,420,164,"continues with a verified pitch"],
 ];
 const source:PdfEvidence={evidence:{format:"pdf",rows:raw.map(([sourceId,...fields])=>({sourceId:String(sourceId),page:1,kind:"paragraph",runs:[{text:String(fields[4])}],observedFont:"Inter-Regular"}))},pages:[{page:1,widthPt:595,heightPt:842,rotation:0,rows:raw.map(([sourceId,...fields])=>({sourceId:String(sourceId),bbox:fields.slice(0,4).map(Number) as [number,number,number,number],measuredSizePt:10}))}],warnings:[{page:1,code:"multi_column_reading_order_requires_review"}]};
 const review=z.strictObject(importEvidence).parse(source.evidence);review.rows[4]={...review.rows[4],kind:"bullet",runs:[{text:review.rows[4].runs[0].text.slice(2)}]};
 const pairs=proposePdfContinuations(source,review);assert(pairs.some(p=>p.firstSourceId==='r1'&&p.nextSourceId==='r2'));
 const pair=pairs.find(p=>p.firstSourceId==='r1')!;
 assert.deepEqual(detachPdfContinuation(source,attachPdfContinuation(source,review,pair),pair),review);
 const inconsistent=structuredClone(source);inconsistent.pages[0].rows[7].bbox[3]+=3;
 assert.equal(proposePdfContinuations(inconsistent,review).some(p=>p.firstSourceId==='r1'),false);
 const crossed=structuredClone(source);crossed.pages[0].rows[5].bbox[0]=145;
 assert.equal(proposePdfContinuations(crossed,review).some(p=>p.firstSourceId==='r1'),false);
 const hyphenated=structuredClone(source);hyphenated.evidence.rows[4].runs[0].text="• A long body line filling the proven right region-";
 const wrong=structuredClone(review);wrong.rows[4].runs[0].text=hyphenated.evidence.rows[4].runs[0].text.slice(2);
 assert.equal(proposePdfContinuations(hyphenated,wrong).some(p=>p.firstSourceId==='r1'),false);
});
