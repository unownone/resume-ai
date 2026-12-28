import { cleanPortrait } from "../packages/word/portrait.ts";
import { selectResumeExport } from "../packages/domain/export-selection.ts";
import {test} from "node:test";
import assert from "node:assert/strict";
import {encodeResumeDocx, inspectResumeDocx} from "../packages/word/export.ts";
import type { ResumeDraft } from "../packages/domain/types.ts";

function storedEntries(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const decoder = new TextDecoder();
  const result = new Map<string,string>();
  let at=0;
  while (view.getUint32(at,true)===0x04034b50) {
    const size=view.getUint32(at+18,true);
    const end=at+30+view.getUint16(at+26,true);
    const name=decoder.decode(bytes.subarray(at+30,end));
    result.set(name,decoder.decode(bytes.subarray(end,end+size)));
    at=end+size;
  }
  return result;
}
test("editable DOCX preserves order, native numbering and links but excludes hidden descendants",()=>{
  const draft: ResumeDraft={id:"fixture",folderId:"synthetic",name:"Word fixture",revision:7,design:{paper:"A4"},children:[
    {id:"work",type:"section",text:"Work",children:[
      {id:"role",type:"role",text:"Engineer",dates:"2024–2026"},
      {id:"list",type:"list",text:"",listStyle:{marker:"decimal"},children:[
        {id:"read",type:"bullet",text:"Read",richText:[{text:"Read",bold:true,href:"https://example.org/?a=1&b=2"}]}
      ]},
      {id:"hidden",type:"section",text:"Hidden",hidden:true,children:[
        {id:"never",type:"paragraph",text:"NEVER_EXPORT",richText:[{text:"NEVER_EXPORT",href:"https://example.invalid/private"}]}
      ]}
    ]},
    {id:"next",type:"section",text:"Education",pageBreakBefore:true}
  ]};
  const {bytes}=encodeResumeDocx(draft);
  const entries=storedEntries(bytes);
  const doc=entries.get("word/document.xml")!;
  const rels=entries.get("word/_rels/document.xml.rels")!;
  assert.ok(doc.indexOf("Engineer")<doc.indexOf("2024–2026"));
  assert.match(doc,/w:numPr/);
  assert.match(doc,/w:tab w:val="right"/);
  assert.match(doc,/w:pageBreakBefore/);
  assert.match(doc,/w:pgSz w:w="11906" w:h="16838"/);
  assert.match(doc,/w:hyperlink/);
  assert.match(rels,/a=1&amp;b=2/);
  assert.doesNotMatch(doc,/NEVER_EXPORT/);
  assert.doesNotMatch(rels,/example.invalid/);
  assert.match(entries.get("word/numbering.xml")!,/w:numFmt w:val="decimal"/);
  assert.deepEqual(bytes,encodeResumeDocx(draft).bytes);
});

test("Word writer recognizes legacy inline typography and keeps relationships editable", () => {
  const { bytes } = encodeResumeDocx({ design: {paper: "Letter"}, children: [
    {id:"body",type:"paragraph",text:"Read **Bold** and [documentation](https://example.org/docs)."}
  ]});
  const entries = storedEntries(bytes);
  assert.match(entries.get("word/document.xml")!, /<w:b\/>/);
  assert.match(entries.get("word/document.xml")!, /<w:pgSz w:w="12240" w:h="15840"/);
  assert.match(entries.get("word/_rels/document.xml.rels")!, /https:\/\/example.org\/docs/);
});

test("Word portrait is internally related, metadata-free, and removed when excluded", () => {
  const photo = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/4QAXRXhpZgAAUFJJVkFURS1GSVhUVVJF/9sAQwAIBgYHBgUIBwcHCQkICgwUDQwLCwwZEhMPFB0aHx4dGhwcICQuJyAiLCMcHCg3KSwwMTQ0NB8nOT04MjwuMzQy/9sAQwEJCQkMCwwYDQ0YMiEcITIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIy/8AAEQgAIAAYAwEiAAIRAQMRAf/EAB8AAAEFAQEBAQEBAAAAAAAAAAABAgMEBQYHCAkKC//EALUQAAIBAwMCBAMFBQQEAAABfQECAwAEEQUSITFBBhNRYQcicRQygZGhCCNCscEVUtHwJDNicoIJChYXGBkaJSYnKCkqNDU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6g4SFhoeIiYqSk5SVlpeYmZqio6Slpqeoqaqys7S1tre4ubrCw8TFxsfIycrS09TV1tfY2drh4uPk5ebn6Onq8fLz9PX29/j5+v/EAB8BAAMBAQEBAQEBAQEAAAAAAAABAgMEBQYHCAkKC//EALURAAIBAgQEAwQHBQQEAAECdwABAgMRBAUhMQYSQVEHYXETIjKBCBRCkaGxwQkjM1LwFWJy0QoWJDThJfEXGBkaJicoKSo1Njc4OTpDREVGR0hJSlNUVVZXWFlaY2RlZmdoaWpzdHV2d3h5eoKDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uLj5OXm5+jp6vLz9PX29/j5+v/aAAwDAQACEQMRAD8A46iiitD50KKKKACiiigAooooA//Z";
  const draft: ResumeDraft = {id:"fixture",folderId:"fixture",revision:1,name:"Example",design:{paper:"A4"},photo,
    children:[{id:"n",type:"header",text:"Fictional"}]};
  const options = {format:"docx",includeContact:false,includeLinks:false,includeImages:true} as const;
  const image = cleanPortrait(photo)!;
  assert.deepEqual([image.width,image.height],[24,32]);
  const { bytes } = encodeResumeDocx(selectResumeExport(draft,options).draft);
  const parts = storedEntries(bytes);
  assert.ok(parts.has("word/media/portrait.jpg"));
  assert.match(parts.get("word/document.xml")!, /r:embed="rIdPortrait"/);
  assert.match(parts.get("word/_rels/document.xml.rels")!, /Target="media\/portrait.jpg"\/>/);
  assert.doesNotMatch(new TextDecoder().decode(bytes), /PRIVATE-FIXTURE|Exif/);
  for (const unsafe of ["https://example.invalid/avatar.jpg",photo.slice(0,-8),photo+"AAAA"]) {
    const output=encodeResumeDocx({...draft,photo:unsafe});
    assert.match(output.warnings.join(" "), /Portrait omitted/);
    assert.equal(storedEntries(output.bytes).has("word/media/portrait.jpg"),false);
  }
  const excluded = encodeResumeDocx(selectResumeExport(draft,{...options,includeImages:false}).draft);
  assert.doesNotMatch(new TextDecoder().decode(excluded.bytes), /portrait\.jpg|rIdPortrait/);
});

test("Word reports local font and unsupported design styles and rejects unsafe link targets", () => {
  const output = encodeResumeDocx({
    design: {font:"Inter", size:10, gap:7, margin:6, color:"#bb0000", align:"center", paper:"A4", layout:"twoColumn", typography:{date:{font:"Georgia"}}},
    children: [
      {id:"role",type:"role",text:"Engineer",typography:{color:"#aa0000"},trailingDetail:{text:"Date detail",href:"https://user:pass@example.org/"}},
      {id:"list",type:"list",text:"",listStyle:{marker:"dash",indent:8},children:[{id:"item",type:"bullet",text:"Fictional"}]}
    ],
  });
  const warnings=output.warnings.join(" ");
  for (const phrase of ["requests the Inter font","Fonts are not embedded","may substitute","Template positioning","native text flow","Custom list indentation","unsupported link target"]) {
    assert.ok(warnings.includes(phrase),phrase);
  }
  const entries=storedEntries(output.bytes);
  assert.match(entries.get("word/document.xml")!,/Date detail/);
  assert.doesNotMatch(entries.get("word/_rels/document.xml.rels")!,/user:pass|example.org/);
  assert.match(entries.get("word/styles.xml")!,/w:ascii="Inter"/);
  assert.match(entries.get("word/document.xml")!,/w:tab w:val="right"/);
});


test("native typography, hierarchical role dates and links retain editable semantics; preflight matches output",()=>{
  const selected={design:{paper:"A4",font:"Arial",size:10,gap:7,margin:6,color:"#aa2244",align:"left",typography:{date:{font:"Georgia",size:9,italic:true},emphasisFont:"DejaVu Sans",underlineLinks:false}},children:[
    {id:"work",type:"section",text:"Work",children:[
      {id:"employer",type:"experience",text:"Fictional Systems",children:[
        {id:"role1",type:"role",text:"Engineer | Jan 2024 – Present",dates:"Jan 2024 – Present",children:[
          {id:"list1",type:"list",text:"",listStyle:{marker:"decimal"},children:[
            {id:"bullet1",type:"bullet",text:"A marked link",richText:[{text:"A marked",bold:true,href:"https://example.org/a?x=1&y=2"},{text:" link",italic:true,href:"https://example.org/a?x=1&y=2"}]},
            {id:"bullet2",type:"bullet",text:"Second item"}
          ]}
        ]},
        {id:"role2",type:"role",text:"Associate",dates:"2022–2024",children:[
          {id:"list2",type:"list",text:"",listStyle:{marker:"decimal"},children:[{id:"bullet3",type:"bullet",text:"Separate list"}]}
        ]}
      ]},
      {id:"para",type:"paragraph",text:"Tab\ttext\nNew line",typography:{font:"DejaVu Serif",size:12,weight:700,color:"#114455",align:"justify",lineHeight:1.25,letterSpacing:.2,spaceBefore:3,italic:true,underline:true,strike:true}},
      {id:"list3",type:"list",text:"",listStyle:{marker:"circle",color:"#123456"},children:[{id:"bullet4",type:"bullet",text:"Circle item"}]}
    ]}
  ]} satisfies Parameters<typeof encodeResumeDocx>[0];
  const output=encodeResumeDocx(selected), parts=storedEntries(output.bytes);
  assert.deepEqual(inspectResumeDocx(selected),output.warnings);
  for (const family of ["Arial","Georgia","DejaVu Sans","DejaVu Serif"]) assert.match(output.warnings.join(" "),new RegExp(`requests the ${family} font`));
  const doc=parts.get("word/document.xml")!, num=parts.get("word/numbering.xml")!, rels=parts.get("word/_rels/document.xml.rels")!;
  assert.equal(doc.match(/Jan 2024 – Present/g)?.length,1,"legacy date and typed date must not be duplicated");
  assert.match(doc,/<w:pStyle w:val="Heading3"\/>/);
  assert.match(doc,/<w:tab\/>.*w:ascii="Georgia".*<w:i\/>.*w:sz w:val="18".*Jan 2024 – Present/);
  assert.match(doc,/<w:spacing w:before="60" w:after="0" w:line="300" w:lineRule="atLeast"\/><w:jc w:val="both"\/>/);
  assert.match(doc,/<w:color w:val="114455"\/><w:spacing w:val="4"\/><w:kern w:val="2"\/><w:sz w:val="24"/);
  assert.match(doc,/<w:t xml:space="preserve">Tab<\/w:t><w:tab\/><w:t xml:space="preserve">text<\/w:t><w:br\/>/);
  assert.equal(doc.match(/<w:hyperlink /g)?.length,1,"contiguous marked label one accessible hyperlink");
  assert.equal(rels.match(/Target="https:/g)?.length,1);
  const label=doc.match(/<w:hyperlink[^>]*>(.*?)<\/w:hyperlink>/)?.[1]??"";
  assert.doesNotMatch(label,/<w:u /,"underlineLinks setting false honored");
  assert.match(label,/<w:b\/>/);assert.match(label,/<w:i\/>/);assert.match(label,/<w:color w:val="AA2244"\/>/);
  assert.deepEqual([...doc.matchAll(/<w:numId w:val="(\d+)"/g)].map(m=>m[1]),["1","1","2","3"]);
  assert.match(num,/<w:lvlText w:val="◦"\/>/);assert.match(num,/<w:lvlText w:val="◦"\/>[^]*?<w:rPr>(?:(?!<\/w:rPr>).)*<w:color w:val="123456"\/>/);
});

test("empty and hidden list groups do not add unused numbering relationships",()=>{
  const output=encodeResumeDocx({design:{paper:"A4"},children:[{id:"name",type:"header",text:"Example"},{id:"empty",type:"list",text:"",children:[{id:"hidden",type:"bullet",text:"Hidden",hidden:true}]},{id:"empty2",type:"list",text:"",children:[{id:"blank",type:"bullet",text:""}]}]});
  const entries=storedEntries(output.bytes);
  assert.equal(entries.has("word/numbering.xml"),false);
  assert.doesNotMatch(entries.get("word/_rels/document.xml.rels")!,/numbering.xml/);
  assert.doesNotMatch(entries.get("word/document.xml")!,/Hidden|w:numPr/);
});

test("nested list uses a real Word list level and preserves the outer numbering sequence",()=>{
  const output=encodeResumeDocx({design:{paper:"A4"},children:[{id:"parent",type:"list",text:"",listStyle:{marker:"decimal"},children:[{id:"first",type:"bullet",text:"Outer first",children:[{id:"nested",type:"list",text:"",children:[{id:"inner1",type:"bullet",text:"Nested first"},{id:"inner2",type:"bullet",text:"Nested second"}]}]},{id:"second",type:"bullet",text:"Outer second"}]}]});
  const parts=storedEntries(output.bytes),doc=parts.get("word/document.xml")!,numbering=parts.get("word/numbering.xml")!;
  assert.deepEqual([...doc.matchAll(/<w:ilvl w:val="(\d+)"\/><w:numId w:val="(\d+)"\/>/g)].map(m=>m.slice(1)),[["0","1"],["1","2"],["1","2"],["0","1"]]);
  assert.match(numbering,/<w:abstractNum w:abstractNumId="2"><w:multiLevelType w:val="multilevel"\/>/);
  assert.match(numbering,/<w:lvl w:ilvl="1">.*?<w:numFmt w:val="decimal"\/>.*?<w:lvlText w:val="%2\."\/>.*?<w:ind w:left="840"/);
});

test("first visible default gap is suppressed, explicit gaps and physical minimum line heights survive",()=>{
 const draft={design:{font:"Inter",size:10,gap:14},children:[
  {id:"hidden",type:"paragraph",text:"Hidden",hidden:true},
  {id:"empty",type:"section",text:"",children:[{id:"first",type:"paragraph",text:"First actual paragraph",typography:{size:24.79,lineHeight:1.02}}]},
  {id:"second",type:"paragraph",text:"Second normal paragraph"},
  {id:"third",type:"paragraph",text:"Third explicit gap",typography:{spaceBefore:2,lineHeight:1.2,size:9.96}},
 ]} satisfies Parameters<typeof encodeResumeDocx>[0];
 const output=encodeResumeDocx(draft),doc=storedEntries(output.bytes).get("word/document.xml")!;
 const paragraphs=[...doc.matchAll(/<w:p>.*?<\/w:p>/g)].map(m=>m[0]);
 assert.equal(paragraphs.length,3);
 assert.match(paragraphs[0],/<w:spacing w:before="0" w:after="0" w:line="506" w:lineRule="atLeast"/);
 assert.match(paragraphs[0],/<w:sz w:val="50"\/>/);
 assert.match(paragraphs[1],/<w:spacing w:before="134" w:after="0"/);
 assert.match(paragraphs[2],/<w:spacing w:before="40" w:after="0" w:line="239" w:lineRule="atLeast"/);
 assert.match(output.warnings.join(" "),/half-point increments/);
 assert.deepEqual(inspectResumeDocx(draft),output.warnings);
 const explicit=encodeResumeDocx({design:{size:10,gap:14},children:[{id:"start",type:"paragraph",text:"Start",typography:{spaceBefore:3}}]});
 assert.match(storedEntries(explicit.bytes).get("word/document.xml")!,/<w:spacing w:before="60"/);
});

test("verified explicit standard bullet indentation is editable and varies per actual item size",()=>{
 const output=encodeResumeDocx({design:{size:10,gap:7},children:[
  {id:"group",type:"list",text:"",listStyle:{marker:"bullet",indent:1.4,markerInset:2},children:[
   {id:"b1",type:"bullet",text:"First",typography:{size:10}},
   {id:"b2",type:"bullet",text:"Second",typography:{size:12},listStyle:{indent:1.5}},
   {id:"bad",type:"bullet",text:"Unsupported inset",listStyle:{markerInset:30}},
  ]},
 ]});
 const parts=storedEntries(output.bytes),doc=parts.get("word/document.xml")!;
 const p=[...doc.matchAll(/<w:p>.*?<\/w:p>/g)].map(m=>m[0]);
 assert.match(p[0],/<w:tab w:val="left" w:pos="280"/);
 assert.match(p[0],/<w:ind w:left="280" w:hanging="240"/);
 assert.match(p[1],/<w:ind w:left="360" w:hanging="320"/);
 assert.doesNotMatch(p[2],/<w:ind /);
 assert.deepEqual([...doc.matchAll(/<w:numId w:val="(\d+)"/g)].map(m=>m[1]),["1","1","1"]);
 assert.match(parts.get("word/numbering.xml")!,/<w:numFmt w:val="bullet"/);
 assert.match(output.warnings.join(" "),/Custom list indentation/);
});

test("Word uses each explicit inline ink ahead of link accent and an independent editable date ink",()=>{
 const output=encodeResumeDocx({design:{color:"#006b58",typography:{date:{color:"#123456"}}},children:[
  {id:"p",type:"role",text:"Linked text",dates:"2022–2024",richText:[
   {text:"Linked",href:"https://example.test",color:"#175b83",bold:true},
   {text:" text",color:"#000000"},
  ]},
 ]});
 const parts=storedEntries(output.bytes),doc=parts.get("word/document.xml")!;
 assert.match(doc,/<w:hyperlink [^>]*>.*?<w:color w:val="175B83".*?Linked.*?<\/w:hyperlink>/);
 assert.match(doc,/<w:color w:val="000000".*? text/);
 assert.match(doc,/<w:color w:val="123456".*?2022–2024/);
});

test("native Word local divider is an editable paragraph border, with explicit quantization warning",()=>{
 const draft={design:{size:10,gap:7},children:[
  {id:"head",type:"section",text:"Heading",dividerAfter:{color:"#123456",widthPt:.53,gapPt:2.75},children:[
   {id:"body",type:"paragraph",text:"Body"},
  ]},
  {id:"head2",type:"paragraph",text:"Second heading",dividerAfter:{color:"#123456",widthPt:.53,gapPt:2.75}},
  {id:"hidden",type:"paragraph",text:"Hidden",hidden:true,dividerAfter:{color:"#000011",widthPt:1,gapPt:2}},
 ]} satisfies Parameters<typeof encodeResumeDocx>[0];
 const output=encodeResumeDocx(draft),doc=storedEntries(output.bytes).get("word/document.xml")!;
 const ps=[...doc.matchAll(/<w:p>.*?<\/w:p>/g)].map(m=>m[0]);
 assert.equal(ps.length,3);
 const native=/<w:pBdr><w:bottom w:val="single" w:sz="4" w:space="3" w:color="123456"\/><w:between w:val="single" w:sz="4" w:space="3" w:color="123456"\/><\/w:pBdr>/;
 assert.match(ps[0],native);assert.doesNotMatch(ps[1],/<w:pBdr>/);assert.match(ps[2],native);
 assert.doesNotMatch(doc,/000011|Hidden/);
 assert.match(output.warnings.join(" "),/widths round to eighth points/);
 assert.deepEqual(inspectResumeDocx(draft),output.warnings);
});

test("reviewed source layout uses native editable unequal columns, full-width lead and next-page sections",()=>{
 const selected={design:{size:10,paper:"Letter",margin:10,flowPlan:[
  {mode:"columns",newPage:false,lead:["lead"],left:["left"],right:["right"],leftFraction:.3,gutterPt:24,readingOrder:"left-first"},
  {mode:"single",newPage:true,blocks:["education"]},
 ]},children:[
  {id:"lead",type:"header",text:"Fictional Name"},
  {id:"left",type:"section",text:"Skills",children:[{id:"one",type:"bullet",text:"Go"}]},
  {id:"right",type:"section",text:"Experience",children:[{id:"role",type:"role",text:"Engineer",dates:"2021–2024"}]},
  {id:"education",type:"section",text:"Education",pageBreakBefore:true,children:[{id:"degree",type:"paragraph",text:"Degree"}]},
  {id:"hidden",type:"paragraph",text:"Hidden",hidden:true},
 ]} satisfies Parameters<typeof encodeResumeDocx>[0];
 const output=encodeResumeDocx(selected),doc=storedEntries(output.bytes).get("word/document.xml")!;
 const plain=[...doc.matchAll(/<w:t xml:space="preserve">(.*?)<\/w:t>/g)].map(m=>m[1]);
 assert.deepEqual(plain,["Fictional Name","Skills","Go","Experience","Engineer","2021–2024","Education","Degree"]);
 const sections=[...doc.matchAll(/<w:sectPr>.*?<\/w:sectPr>/g)].map(m=>m[0]);
 assert.equal(sections.length,3);
 assert.match(sections[0],/<w:type w:val="nextPage".*?<w:cols w:num="1"\/>/);
 assert.match(sections[1],/<w:type w:val="continuous".*?<w:cols w:num="2" w:equalWidth="0" w:space="480"/);
 const cols=[...sections[1].matchAll(/<w:col w:w="(\d+)" w:space="(\d+)"/g)].map(m=>m.slice(1).map(Number));
 const total=12240-2*Math.round(10*1440/25.4)-480;
 assert.deepEqual(cols,[[Math.round(total*.3),480],[total-Math.round(total*.3),0]]);
 assert.match(doc,new RegExp('<w:tab w:val="right" w:pos="'+cols[1][0]+'"'));
 assert.match(sections[2],/<w:type w:val="nextPage".*?<w:cols w:num="1"\/>/);
 assert.equal((doc.match(/<w:br w:type="column"\/>/g)||[]).length,1);
 assert.doesNotMatch(doc,/<w:pageBreakBefore\/>|Hidden|<w:tbl>|<w:drawing>/);
 assert.match(output.warnings.join(" "),/editable Word sections and column breaks/);
 assert.deepEqual(inspectResumeDocx(selected),output.warnings);
});
test("right-first flow retains exact canonical order and explicit segments with honest single-column fallback; stale flow does not force layout",()=>{
 const selected={design:{size:10,flowPlan:[
  {mode:"columns",newPage:false,lead:[],left:["second"],right:["first"],leftFraction:.3,gutterPt:24,readingOrder:"right-first"},
  {mode:"single",newPage:true,blocks:["third"]},
 ]},children:[
  {id:"first",type:"paragraph",text:"Read first"},
  {id:"second",type:"paragraph",text:"Read second"},
  {id:"third",type:"section",text:"Read third"},
 ]} satisfies Parameters<typeof encodeResumeDocx>[0];
 const output=encodeResumeDocx(selected),doc=storedEntries(output.bytes).get("word/document.xml")!;
 assert.deepEqual([...doc.matchAll(/<w:t xml:space="preserve">(.*?)<\/w:t>/g)].map(m=>m[1]),["Read first","Read second","Read third"]);
 assert.equal((doc.match(/<w:type w:val="nextPage"\/>/g)||[]).length,2);
 assert.doesNotMatch(doc,/w:num="2"|w:type="column"/);
 assert.match(output.warnings.join(" "),/single editable Word column/);
 const stale=structuredClone(selected);stale.children.push({id:"new",type:"paragraph",text:"New root"});
 const fallback=encodeResumeDocx(stale),xml=storedEntries(fallback.bytes).get("word/document.xml")!;
 assert.match(xml,/New root/);assert.doesNotMatch(xml,/w:type="column"|<w:type w:val="nextPage"/);
 assert.match(fallback.warnings.join(" "),/no longer matches/);
});

test("native numbering and paragraph mark use actual resolved typography and reviewed minimum leading, not document fallback",()=>{
 const draft={design:{font:"Instrument Sans",size:11,color:"#175b83"},children:[
  {id:"heading",type:"header",text:"Heading",typography:{font:"Raleway",size:24.79,weight:700,color:"#000000"}},
  {id:"list",type:"list",text:"",listStyle:{marker:"bullet",color:"#000000"},children:[
   {id:"a",type:"bullet",text:"Long justified editable item.",typography:{font:"Noto Sans",size:9.96,weight:400,lineHeight:1.2,align:"justify",spaceBefore:2.1,color:"#000000"}},
   {id:"b",type:"bullet",text:"Next editable item.",typography:{font:"Noto Sans",size:9.96,weight:400,lineHeight:1.2,color:"#000000"}},
  ]},
 ]} satisfies Parameters<typeof encodeResumeDocx>[0];
 const output=encodeResumeDocx(draft),parts=storedEntries(output.bytes),doc=parts.get("word/document.xml")!;
 const num=parts.get("word/numbering.xml")!;
 assert.match(num,/<w:lvlText w:val="•"\/>.*?<w:rPr><w:rFonts w:ascii="Noto Sans".*?<w:b w:val="0"\/>.*?<w:color w:val="000000"\/><w:sz w:val="20"/);
 const pp=[...doc.matchAll(/<w:pPr>.*?<\/w:pPr>/g)].map(m=>m[0]);
 assert.match(pp[0],/<w:rPr><w:rFonts w:ascii="Raleway".*?<w:sz w:val="50"/);
 assert.match(pp[1],/<w:spacing w:before="42" w:after="0" w:line="239" w:lineRule="atLeast"\/><w:jc w:val="both"\/><w:rPr><w:rFonts w:ascii="Noto Sans".*?<w:sz w:val="20"/);
 assert.doesNotMatch(doc,/w:lineRule="exact"/);
 assert.match(doc,/<w:spacing w:val="-17"\/>/,"default browser name tracking matches native title where no template overrides");
 assert.match(output.warnings.join(" "),/half-point increments/);
});

test("Word reviewed panel uses a native natural-height shaded cell inside the left column",()=>{
 const draft={design:{size:10,paper:"Letter",margin:10,flowPlan:[
  {mode:"columns",newPage:false,lead:[],left:["l"],right:["r"],leftFraction:.3,gutterPt:24,readingOrder:"left-first",leftPanel:{color:"#e8eef3",paddingPt:[1.25,2.997,0,2.988]}},
 ]},children:[
  {id:"l",type:"section",text:"Left",children:[{id:"p",type:"paragraph",text:"Editable panel body"}]},
  {id:"r",type:"section",text:"Right"},
 ]} satisfies Parameters<typeof encodeResumeDocx>[0];
 const output=encodeResumeDocx(draft),doc=storedEntries(output.bytes).get("word/document.xml")!;
 const cell=doc.match(/<w:tcPr>(.*?)<\/w:tcPr>(.*?)<\/w:tc>/);
 assert(cell);
 assert.match(cell[1],/<w:shd w:val="clear" w:color="auto" w:fill="E8EEF3"\/>/);
 assert.match(cell[1],/<w:tcMar><w:top w:w="25" w:type="dxa"\/><w:left w:w="60" w:type="dxa"\/><w:bottom w:w="0" w:type="dxa"\/><w:right w:w="60" w:type="dxa"\/><\/w:tcMar>/);
 assert.match(cell[2],/Left.*Editable panel body/);assert.doesNotMatch(cell[2],/Right/);
 assert.equal((doc.match(/<w:tbl>/g)||[]).length,1);
 assert.match(doc,/<w:tblInd w:w="60" w:type="dxa"\/>/,"align outer shaded panel by exact leading cell padding");
 const zero=structuredClone(draft),panel=zero.design.flowPlan[0].leftPanel;
 panel.paddingPt[3]=0;
 assert.match(storedEntries(encodeResumeDocx(zero).bytes).get("word/document.xml")!,/<w:tblInd w:w="0" w:type="dxa"\/>/);

 assert.doesNotMatch(doc,/w:trHeight|w:tblpPr|w:drawing|w:txbxContent/);
 assert.match(doc,/<w:br w:type="column"\/>/);
 assert.match(output.warnings.join(" "),/natural height/);
 assert.match(output.warnings.join(" "),/nearest twentieth/);
 assert.deepEqual(inspectResumeDocx(draft),output.warnings);
});

test("Word reviewed page top inset is physical per-section margin, shared by lead and continuous columns; incompatible plans use global margin",()=>{
 const draft={design:{size:10,margin:12,marginTop:13,flowPlan:[
  {mode:"columns",newPage:false,lead:["h"],left:["l"],right:["r"],leftFraction:.3,gutterPt:20,readingOrder:"left-first",topInsetMm:8.25},
  {mode:"single",newPage:true,blocks:["p2"],topInsetMm:0},
  {mode:"single",newPage:true,blocks:["p3"]},
 ]},children:[
  {id:"h",type:"header",text:"Full-width header"},
  {id:"l",type:"paragraph",text:"Left"},
  {id:"r",type:"paragraph",text:"Right"},
  {id:"p2",type:"section",text:"Second page",pageBreakBefore:true},
  {id:"p3",type:"section",text:"Third page",pageBreakBefore:true},
 ]} satisfies Parameters<typeof encodeResumeDocx>[0];
 const getDoc=(d:Parameters<typeof encodeResumeDocx>[0])=>storedEntries(encodeResumeDocx(d).bytes).get("word/document.xml")!;
 const tops=(doc:string)=>[...doc.matchAll(/<w:pgMar w:top="(\d+)"/g)].map(m=>Number(m[1]));
 const doc=getDoc(draft),first=Math.round(8.25*1440/25.4),global=Math.round(13*1440/25.4);
 assert.deepEqual(tops(doc),[first,first,0,global]);
 assert.doesNotMatch(doc,/<w:pageBreakBefore\/>/);
 const invalid=structuredClone(draft);invalid.children.push({id:"x",type:"paragraph",text:"New root"});
 assert.deepEqual(tops(getDoc(invalid)),[global]);
 const incompatible=structuredClone(draft),s=incompatible.design.flowPlan[0];assert(s.mode==="columns");
 s.readingOrder="right-first";[s.left,s.right]=[s.right,s.left];
 assert.deepEqual(tops(getDoc(incompatible)),[global,0,global]);
 assert.match(getDoc(incompatible),/Left.*Right/);
});

test("layout-free native Word enables the selected font's own pair kerning without inventing tracking or scaling",()=>{
 const draft={design:{font:"Inter",size:10},children:[
  {id:"body",type:"paragraph",text:"Backend-focused",typography:{font:"Inter",size:9.96,weight:400}},
  {id:"role",type:"role",text:"Office manager",dates:"2022–2024",typography:{font:"Inter",size:9.96,weight:400}},
 ]} satisfies Parameters<typeof encodeResumeDocx>[0];
 const xml=storedEntries(encodeResumeDocx(draft).bytes).get("word/document.xml")!;
 const body=xml.match(/<w:r><w:rPr>(.*?)<\/w:rPr><w:t xml:space="preserve">Backend-focused/);
 assert(body);
 assert.match(body[1],/<w:rFonts w:ascii="Inter"/);
 assert.match(body[1],/<w:kern w:val="2"\/><w:sz w:val="20"\/>/);
 assert.doesNotMatch(body[1],/<w:spacing |<w:w /);
 assert.equal((xml.match(/<w:kern w:val="2"\/>/g)||[]).length,3,"body, role and date all use native font kerning");
 const template=storedEntries(encodeResumeDocx({...draft,design:{...draft.design,layout:"twoColumn"}}).bytes).get("word/document.xml")!;
 assert.doesNotMatch(template,/<w:kern /);
});

test("Word mixed physical inline sizes retain native links/marks and nearest legal halfpoints without changing paragraph minimum",()=>{
 const href="https://example.test/inline";
 const draft={design:{font:"Inter",size:10},children:[
  {id:"p",type:"paragraph",text:"Large small base",typography:{size:10,lineHeight:1.2},richText:[
   {text:"Large",sizePt:13.7,bold:true,color:"#175b83",href},
   {text:" small",sizePt:8.962,italic:true,color:"#000000",href},
   {text:" base"},
  ]},
 ]} satisfies Parameters<typeof encodeResumeDocx>[0];
 const output=encodeResumeDocx(draft),doc=storedEntries(output.bytes).get("word/document.xml")!;
 const runs=Array.from(doc.matchAll(/<w:r><w:rPr>(.*?)<\/w:rPr><w:t xml:space="preserve">(.*?)<\/w:t>/g));
 assert.deepEqual(runs.map(m=>m[2]),["Large"," small"," base"]);
 assert.match(runs[0][1],/<w:b\/>.*?<w:color w:val="175B83"\/>.*?<w:sz w:val="27"/);
 assert.match(runs[1][1],/<w:i\/>.*?<w:color w:val="000000"\/>.*?<w:sz w:val="18"/);
 assert.match(runs[2][1],/<w:sz w:val="20"/);
 assert.equal((doc.match(/<w:hyperlink /g)||[]).length,1);
 assert.match(doc,/w:line="240" w:lineRule="atLeast"/);
 assert.doesNotMatch(doc,/w:lineRule="exact"/);
 assert.match(output.warnings.join(" "),/half-point increments/);
});

test("native Word trailing detail has independent editable typography and does not inherit semantic role date settings",()=>{
 const draft={design:{font:"Inter",size:10,color:"#175b83",typography:{date:{font:"Noto Sans",size:7,italic:true,color:"#111111"}}},children:[
  {id:"p",type:"paragraph",text:"Training",typography:{font:"Inter",size:10,weight:400},trailingDetail:{text:"2022",href:"https://example.test/cert",typography:{font:"Raleway",size:13.7,weight:700,italic:false,color:"#000000"}}},
  {id:"plain",type:"paragraph",text:"Other",typography:{font:"Inter",size:10,weight:400,italic:true},trailingDetail:{text:"Plain detail"}},
  {id:"role",type:"role",text:"Role",dates:"2020–2024"},
 ]} satisfies Parameters<typeof encodeResumeDocx>[0];
 const result=encodeResumeDocx(draft),doc=storedEntries(result.bytes).get("word/document.xml")!;
 assert.match(doc,/<w:hyperlink [^>]*>.*?<w:rFonts w:ascii="Raleway".*?<w:b\/>.*?<w:i w:val="0"\/>.*?<w:color w:val="000000"\/>.*?<w:sz w:val="27".*?2022<\/w:t>/);
 assert.match(doc,/<w:rFonts w:ascii="Inter"[^>]*\/>.*?<w:i\/>.*?<w:sz w:val="20".*?Plain detail<\/w:t>/);
 assert.match(doc,/<w:rFonts w:ascii="Noto Sans"[^>]*\/>.*?<w:i\/>.*?<w:color w:val="111111"\/>.*?<w:sz w:val="14".*?2020–2024/);
 assert.equal((doc.match(/<w:tab w:val="right"/g)||[]).length,3);
 assert.match(result.warnings.join(" "),/requests the Raleway font/);
});

test("reviewed panel exterior start uses a bounded empty native flow paragraph, not a painted padding or text box",()=>{
 const draft={design:{size:10,paper:"Letter",margin:10,flowPlan:[
  {mode:"columns",newPage:false,lead:[],left:["l"],right:["r"],leftFraction:.3,gutterPt:24,readingOrder:"left-first",leftPanel:{color:"#e7f0f5",paddingPt:[12.6,2.997,5.7,2.988],startPt:11}},
 ]},children:[
  {id:"l",type:"paragraph",text:"Left body"},
  {id:"r",type:"paragraph",text:"Right body"},
 ]} satisfies Parameters<typeof encodeResumeDocx>[0];
 const output=encodeResumeDocx(draft),doc=storedEntries(output.bytes).get("word/document.xml")!;
 assert.match(doc,/<w:body><w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="220" w:lineRule="exact"\/><\/w:pPr><\/w:p><w:tbl>/);
 assert.match(doc,/<w:tcMar><w:top w:w="252".*?<w:bottom w:w="114"/);
 assert.doesNotMatch(doc,/w:trHeight|w:tblpPr|w:txbxContent|w:drawing/);
 assert.deepEqual([...doc.matchAll(/<w:t xml:space="preserve">(.*?)<\/w:t>/g)].map(m=>m[1]),["Left body","Right body"]);
 const zero=structuredClone(draft);zero.design.flowPlan[0].leftPanel.startPt=0;
 assert.match(storedEntries(encodeResumeDocx(zero).bytes).get("word/document.xml")!,/<w:body><w:tbl>/);
});

test("Word preserves reviewed fixed whitespace lexical text and adjacent hyperlinks with honest native width fallback",()=>{
 const runs=[{text:"Contact",href:"https://example.test/contact"},{text:" ",spacePt:9.963},{text:"Portfolio",href:"https://example.test/portfolio",bold:true}];
 const draft={design:{font:"Inter",size:10},children:[{id:"p",type:"paragraph",text:runs.map(r=>r.text).join(""),richText:runs}]} satisfies Parameters<typeof encodeResumeDocx>[0];
 const result=encodeResumeDocx(draft),doc=storedEntries(result.bytes).get("word/document.xml")!;
 assert.deepEqual(Array.from(doc.matchAll(/<w:t xml:space="preserve">(.*?)<\/w:t>/g),m=>m[1]),["Contact"," ","Portfolio"]);
 assert.equal((doc.match(/<w:hyperlink /g)||[]).length,2);
 assert.doesNotMatch(doc,/<w:spacing w:val=/);
 assert.match(result.warnings.join(" "),/fixed inline spacing as ordinary editable whitespace/);
});

test("Word groups fixed lexical spacing fallback in the same native hyperlink",()=>{
 const href="https://example.test/contact",runs=[{text:"Visit",href,bold:true},{text:" ",href,spacePt:9.963},{text:"Portfolio",href,color:"#175b83"}];
 const draft={design:{font:"Inter",size:10},children:[{id:"p",type:"paragraph",text:runs.map(r=>r.text).join(""),richText:runs}]} satisfies Parameters<typeof encodeResumeDocx>[0];
 const result=encodeResumeDocx(draft),doc=storedEntries(result.bytes).get("word/document.xml")!;
 assert.deepEqual(Array.from(doc.matchAll(/<w:t xml:space="preserve">(.*?)<\/w:t>/g),m=>m[1]),["Visit"," ","Portfolio"]);
 assert.equal((doc.match(/<w:hyperlink /g)||[]).length,1);
 assert.match(doc,/<w:hyperlink [^>]*>.*?>Visit<\/w:t>.*?> <\/w:t>.*?>Portfolio<\/w:t>.*?<\/w:hyperlink>/);
 assert.match(result.warnings.join(" "),/fixed inline spacing as ordinary editable whitespace/);
});

test("inline semantic root heading remains one editable paragraph with independent heading range and following children",()=>{
 const draft={design:{font:"Inter",size:10},children:[
  {id:"prior",type:"section",text:"Previous",children:[{id:"body",type:"paragraph",text:"Ends here.",typography:{font:"Inter",size:10,color:"#000000"}}]},
  {id:"heading",type:"section",inlineAfter:"body",text:"Next heading",typography:{spaceBefore:0,font:"Raleway",size:12,weight:700,color:"#175b83"},dividerAfter:{color:"#175b83",widthPt:.5,gapPt:1},children:[{id:"child",type:"paragraph",text:"Continued child."}]}
 ]} satisfies Parameters<typeof encodeResumeDocx>[0];
 const result=encodeResumeDocx(draft),doc=storedEntries(result.bytes).get("word/document.xml")!;
 assert.equal((doc.match(/Next heading/g)||[]).length,1);
 const paragraphs=doc.match(/<w:p>.*?<\/w:p>/g)!;
 const paired=paragraphs.find(p=>p.includes("Ends here."))!;
 assert.match(paired,/<w:pStyle w:val="Normal"\/>/);
 assert.match(paired,/<w:pBdr>.*?w:color="175B83"/);
 assert.match(paired,/Ends here.<\/w:t>.*?<w:t xml:space="preserve"> <\/w:t>.*?<w:bookmarkStart.*?<w:rFonts w:ascii="Raleway".*?<w:b\/>.*?<w:color w:val="175B83".*?<w:sz w:val="24".*?Next heading.*?<w:bookmarkEnd/);
 assert(paragraphs.some(p=>p.includes("Continued child.")));
 const justified:Parameters<typeof encodeResumeDocx>[0]=structuredClone(draft);
 justified.children[0].children![0].typography={...justified.children[0].children![0].typography,align:"justify"};
 justified.children[1].typography={...justified.children[1].typography,align:"left"};
 const justifiedDoc=storedEntries(encodeResumeDocx(justified).bytes).get("word/document.xml")!;
 const shared=justifiedDoc.match(/<w:p>.*?<\/w:p>/g)!.find(p=>p.includes("Ends here."))!;
 assert.match(shared,/<w:jc w:val="both"\/>/);
 assert.match(shared,/Ends here.*ResumeAIInlineHeading.*Next heading/);
 assert.doesNotMatch(shared,/w:val="distribute"|w:val="thaiDistribute"/);
 const stale=structuredClone(draft);stale.children[1].inlineAfter="absent";
 const doc2=storedEntries(encodeResumeDocx(stale).bytes).get("word/document.xml")!;
 assert.doesNotMatch(doc2,/ResumeAIInlineHeading/);
 assert.match(doc2,/<w:pStyle w:val="Heading1"\/>/);
});

test("Word compact display proof only affects the exact reviewed display pair as editable proportional spacing", async()=>{
 const {reviewedLeadingFixture}=await import("./fixtures/word-reviewed-leading.mjs");
 const draft=reviewedLeadingFixture() as Parameters<typeof encodeResumeDocx>[0];
 const original=structuredClone(draft);
 const candidate=encodeResumeDocx(draft);
 const doc=storedEntries(candidate.bytes).get("word/document.xml")!;
 assert.match(doc,/w:line="181" w:lineRule="auto"/);
 assert.match(doc,/w:line="148" w:lineRule="auto"/);
 assert.equal((doc.match(/w:lineRule="auto"/g)||[]).length,2);
 assert.doesNotMatch(doc,/<w:w\s|<w:position|<w:fitText/);
 assert.match(doc,/w:sz w:val="50"/);assert.match(doc,/w:sz w:val="29"/);
 assert.match(doc,/w:hyperlink/);
 assert.ok(candidate.warnings.some(w=>w.includes("reviewed single-line display pair")));
 assert.deepEqual(draft,original);
 const stale=structuredClone(draft);stale.children[0].text+=" edited";
 assert.doesNotMatch(storedEntries(encodeResumeDocx(stale).bytes).get("word/document.xml")!,/w:lineRule="auto"/);
 const changed=structuredClone(draft);changed.design.marginTop=20;
 assert.doesNotMatch(storedEntries(encodeResumeDocx(changed).bytes).get("word/document.xml")!,/w:lineRule="auto"/);
});

test("reviewed Word flow uses safe proportional physical body pitch only on uniform supported runs",()=>{
 const draft:Parameters<typeof encodeResumeDocx>[0]={
  design:{paper:"A4",size:9.9626,margin:15,font:"Noto Sans",flowPlan:[{mode:"single",blocks:["safe","mixed","link","unsupported"],newPage:false}]},
  children:[
   {id:"safe",type:"paragraph",text:"Verified body line pitch across wrapped editable text.",typography:{font:"Noto Sans",size:9.9626,weight:400,lineHeight:1.2}},
   {id:"mixed",type:"paragraph",text:"Mixed small and large.",typography:{font:"Noto Sans",size:9.9626,weight:400,lineHeight:1.2},richText:[{text:"Mixed small and "},{text:"large.",sizePt:15,bold:true}]},
   {id:"link",type:"paragraph",text:"Underlined link",typography:{font:"Noto Sans",size:9.9626,weight:400,lineHeight:1.2},richText:[{text:"Underlined link",href:"https://example.test",underline:true}]},
   {id:"unsupported",type:"paragraph",text:"unknown unsupported 文字",typography:{font:"Noto Sans",size:9.9626,weight:400,lineHeight:1.2}},
  ]
 };
 const result=encodeResumeDocx(draft);
 const doc=storedEntries(result.bytes).get("word/document.xml")!;
 assert.equal((doc.match(/w:lineRule="auto"/g)||[]).length,1);
 assert.match(doc,/w:line="211" w:lineRule="auto"/);
 assert.equal((doc.match(/w:line="239" w:lineRule="atLeast"/g)||[]).length,3);
 assert.match(doc,/w:hyperlink/);
 assert.ok(result.warnings.some(w=>w.includes("Explicit reviewed body line pitch")));
 const ordinary=structuredClone(draft);delete ordinary.design.flowPlan;
 assert.doesNotMatch(storedEntries(encodeResumeDocx(ordinary).bytes).get("word/document.xml")!,/w:lineRule="auto"/);
});

test("reviewed right end inset preserves two editable column widths and applies only right-column paragraph indentation",()=>{
 const original={design:{paper:"Letter",margin:10,flowPlan:[
  {mode:"columns",newPage:false,lead:["h"],left:["l"],right:["r"],leftFraction:.3,gutterPt:24,readingOrder:"left-first"},
  {mode:"single",newPage:true,blocks:["p2"]},
 ]},children:[
  {id:"h",type:"header",text:"Full lead"},
  {id:"l",type:"paragraph",text:"Left column"},
  {id:"r",type:"section",text:"Right column",children:[
   {id:"b",type:"bullet",text:"Right bullet",typography:{size:10},listStyle:{marker:"bullet",indent:1,markerInset:2}},
   {id:"role",type:"role",text:"Right role",dates:"2024–2026"},
  ]},
  {id:"p2",type:"paragraph",text:"Second page"},
 ]} satisfies Parameters<typeof encodeResumeDocx>[0];
 const reviewed=structuredClone(original);
 reviewed.design.flowPlan[0]={...reviewed.design.flowPlan[0],gutterPt:21.4,rightEndInsetPt:2.6} as typeof reviewed.design.flowPlan[0];
 const result=encodeResumeDocx(reviewed),d=storedEntries(result.bytes).get("word/document.xml")!,base=storedEntries(encodeResumeDocx(original).bytes).get("word/document.xml")!;
 const widths=(s:string)=>[...s.matchAll(/<w:col w:w="(\d+)" w:space="(\d+)"/g)].map(m=>m.slice(1).map(Number));
 const old=widths(base),next=widths(d);assert.deepEqual(next,[[old[0][0],old[0][1]-52],[old[1][0]+52,0]]);
 assert.match(d,new RegExp('<w:tab w:val="right" w:pos="'+old[1][0]+'"/>'));
 const ps=[...d.matchAll(/<w:p>.*?<\/w:p>/g)].map(m=>m[0]);
 for(const text of ["Full lead","Left column","Second page"])assert.doesNotMatch(ps.find(p=>p.includes(text))!,/<w:ind[^>]*w:right/);
 for(const text of ["Right column","Right role"])assert.match(ps.find(p=>p.includes(text))!,/<w:ind w:right="52"\/>/);
 assert.match(ps.find(p=>p.includes("Right bullet"))!,/<w:ind w:left="200" w:hanging="160" w:right="52"\/>/);
 assert.equal((d.match(/<w:br w:type="column"\/>/g)??[]).length,1);
 assert.equal((d.match(/<w:cols w:num="2"/g)??[]).length,1);
 assert.deepEqual(inspectResumeDocx(reviewed),result.warnings);
 assert.match(result.warnings.join(" "),/trailing inset is editable native paragraph indentation/);
});

import {applicableNativeDisplayBaselines,applicableNativeAdvanceWitnesses,firstDisplayNodeSha256,nativeDisplayDocumentSha256,type NativeDisplayBaselines} from "../packages/domain/flow-layout.ts";
import {latex} from "../packages/latex/index.ts";
test("native-only baseline witness changes only the two exact editable Word rows and strips on incompatible export selections",()=>{
 const draft:ResumeDraft={id:"native-anchor",folderId:"folder",name:"Fictional",revision:1,design:{font:"Inter",paper:"Letter",margin:16,marginTop:12.16,size:11,gap:14,color:"#006b58",align:"left"},
 children:[
 {id:"a",type:"paragraph",text:"MIRA EXAMPLE",typography:{font:"Inter",weight:700,size:24.7871,lineHeight:1.0198,italic:false}},
 {id:"b",type:"paragraph",text:"Platform Engineer",typography:{font:"Inter",weight:400,size:11.9552,lineHeight:1.0198,spaceBefore:0,italic:false}},
 {id:"contact",type:"contact",text:"example.test",richText:[{text:"example.test",href:"https://example.test"}]},
 {id:"work",type:"section",text:"Work",children:[{id:"p",type:"paragraph",text:"Fictional experience"}]}
 ]};
 const [a,b]=draft.children,witness:NativeDisplayBaselines={firstId:a.id,nextId:b.id,firstSha256:firstDisplayNodeSha256(a),nextSha256:firstDisplayNodeSha256(b),documentSha256:nativeDisplayDocumentSha256(draft.design,draft.children),paper:"Letter",baseTopInsetMm:12.16,sourceFirstBaselinePt:55.474,sourceNextBaselinePt:69.422};
 const reviewed={...draft,design:{...draft.design,nativeDisplayBaselines:witness}};
 const output=encodeResumeDocx(reviewed),plain=encodeResumeDocx(draft),document=storedEntries(output.bytes).get("word/document.xml")!;
 const ps=[...document.matchAll(/<w:p>.*?<\/w:p>/g)].map(m=>m[0]);
 assert.match(ps[0],/w:line="208" w:lineRule="auto"/);assert.match(ps[1],/w:line="180" w:lineRule="auto"/);
 assert.doesNotMatch(ps[2],/w:lineRule="auto"/);assert.doesNotMatch(document,/<w:br w:type="column"/);
 assert.equal(latex(draft),latex(reviewed));
 const selection=selectResumeExport(reviewed,{format:"docx",includeLinks:true,includeContact:true,includeImages:false});
 assert.ok(applicableNativeDisplayBaselines(selection.draft));
 assert.deepEqual(encodeResumeDocx(selection.draft).bytes,output.bytes);
 for(const options of [{includeLinks:false},{includeContact:false},{paper:"A4" as const},{sectionIds:[]}]){
  const selected=selectResumeExport(reviewed,{format:"docx",includeLinks:true,includeContact:true,includeImages:false,...options});
  assert.equal(selected.draft.design.nativeDisplayBaselines,undefined);
 }
 const modified=structuredClone(reviewed);modified.children[3].children![0].text="Changed";
 assert.equal(applicableNativeDisplayBaselines(modified),undefined);
 assert.deepEqual(encodeResumeDocx({...draft,design:{...draft.design,nativeDisplayBaselines:{...witness,documentSha256:"a".repeat(64)}}}).bytes,plain.bytes);
});

test("native-only display witness also retains existing reviewed single TeX page plan without changing LaTeX flow",()=>{
 const draft:ResumeDraft={id:"native-tex",folderId:"folder",name:"Fictional",revision:1,design:{font:"Inter",paper:"Letter",margin:16,marginTop:13.208,size:9.9626,gap:14,color:"#006b58",align:"left",flowPlan:[{mode:"single",blocks:["a","b","body"],newPage:false,topInsetMm:12.165}]},
 children:[{id:"a",type:"paragraph",text:"MIRA EXAMPLE",typography:{font:"Inter",weight:700,size:24.787,lineHeight:1.0198,italic:false}},
 {id:"b",type:"paragraph",text:"Platform Engineer",typography:{font:"Inter",weight:400,size:11.9552,lineHeight:1.0198,spaceBefore:0,italic:false}},
 {id:"body",type:"paragraph",text:"Fictional"}]};
 const [a,b]=draft.children,witness:NativeDisplayBaselines={firstId:a.id,nextId:b.id,firstSha256:firstDisplayNodeSha256(a),nextSha256:firstDisplayNodeSha256(b),documentSha256:nativeDisplayDocumentSha256(draft.design,draft.children),paper:"Letter",baseTopInsetMm:12.165,sourceFirstBaselinePt:55.474,sourceNextBaselinePt:69.422};
 const reviewed={...draft,design:{...draft.design,nativeDisplayBaselines:witness}};
 const output=encodeResumeDocx(reviewed),doc=storedEntries(output.bytes).get("word/document.xml")!;
 assert.match(doc,/w:line="208" w:lineRule="auto"/);assert.match(doc,/w:line="180" w:lineRule="auto"/);
 assert.match(doc,/<w:pgMar w:top="690"/);assert.equal(latex(draft),latex(reviewed));assert.deepEqual(reviewed.design.flowPlan,draft.design.flowPlan);
});

test("native-only third source row applies exact calibrated gap, preserves hyperlinks and other formats, rejects stale source and selection",()=>{
 const draft:ResumeDraft={id:"native-third",folderId:"folder",name:"Fictional",revision:1,design:{font:"Inter",paper:"Letter",margin:16,marginTop:12.16,size:11,gap:14,color:"#006b58",align:"left",typography:{underlineLinks:false}},
 children:[
 {id:"a",type:"paragraph",text:"MIRA EXAMPLE",typography:{font:"Inter",weight:700,size:24.7871,lineHeight:1.0198,italic:false}},
 {id:"b",type:"paragraph",text:"Platform Engineer",typography:{font:"Inter",weight:400,size:11.9552,lineHeight:1.0198,spaceBefore:0,italic:false}},
 {id:"c",type:"paragraph",text:"mira@example.test Project portfolio Example City",typography:{font:"Inter",size:9.9626,weight:400,italic:false,spaceBefore:1.76},richText:[{text:"mira@example.test",href:"mailto:mira@example.test"},{text:" "},{text:"Project portfolio",href:"https://example.test/mira"},{text:" Example City"}]},
 {id:"d",type:"paragraph",text:"Summary",typography:{font:"Inter",size:11.9552,weight:700,italic:false,spaceBefore:3.14}}
 ]};
 const [a,b,c,d]=draft.children,witness:NativeDisplayBaselines={firstId:a.id,nextId:b.id,firstSha256:firstDisplayNodeSha256(a),nextSha256:firstDisplayNodeSha256(b),documentSha256:nativeDisplayDocumentSha256(draft.design,draft.children),paper:"Letter",baseTopInsetMm:12.16,sourceFirstBaselinePt:55.474,sourceNextBaselinePt:69.422,third:{blockId:c.id,followingId:d.id,blockSha256:firstDisplayNodeSha256(c),followingSha256:firstDisplayNodeSha256(d),sourceBaselinePt:83.369,sourceFollowingBaselinePt:102.298}};
 const reviewed={...draft,design:{...draft.design,nativeDisplayBaselines:witness}},result=encodeResumeDocx(reviewed),parts=storedEntries(result.bytes),doc=parts.get("word/document.xml")!;
 const target=[...doc.matchAll(/<w:p>.*?<\/w:p>/g)].map(m=>m[0]).find(p=>p.includes("mira@example.test"))!;
 assert.match(target,/w:before="42" w:after="0" w:line="240" w:lineRule="auto"/);
 assert.equal((target.match(/<w:hyperlink /g)??[]).length,2);
 assert.match(parts.get("word/_rels/document.xml.rels")!,/mailto:mira@example\.test/);
 assert.equal(latex(reviewed),latex(draft));
 assert.equal(selectResumeExport(reviewed,{format:"docx",includeLinks:false,includeContact:true,includeImages:false}).draft.design.nativeDisplayBaselines,undefined);
 const stale=structuredClone(reviewed);stale.children[3].text="Changed";assert.equal(applicableNativeDisplayBaselines(stale),undefined);
 assert.match(storedEntries(encodeResumeDocx(stale).bytes).get("word/document.xml")!,/w:before="35"/);
});

test("complete literal authored Word flow applies only legal adopted-font relative line boxes and exact source-derived positive gaps",()=>{
 const draft:ResumeDraft={id:"native-authored",folderId:"folder",name:"Fictional",revision:1,
 design:{font:"Inter",paper:"Letter",margin:16,marginTop:13.208,marginRight:15.748,marginLeft:15.748,size:9.9626,gap:14,color:"#006b58",align:"left",typography:{underlineLinks:false},flowPlan:[{mode:"single",blocks:["a","b","c","d"],newPage:false,topInsetMm:12.165}]},
 children:[
 {id:"a",type:"paragraph",text:"MIRA EXAMPLE",typography:{font:"Inter",weight:700,size:24.787,lineHeight:1.0198,italic:false,letterSpacing:0}},
 {id:"b",type:"paragraph",text:"Platform Engineer",typography:{font:"Inter",weight:400,size:11.9552,lineHeight:1.0198,spaceBefore:0,italic:false,letterSpacing:0}},
 {id:"c",type:"paragraph",text:"mira@example.test Project portfolio Example City",typography:{font:"Inter",weight:400,size:9.9626,lineHeight:1.2,spaceBefore:3.27,italic:false,letterSpacing:0},richText:[{text:"mira@example.test",href:"mailto:mira@example.test"},{text:" ",spacePt:9.9626},{text:"Project portfolio",href:"https://example.test/mira"},{text:" ",spacePt:9.9626},{text:"Example City"}]},
 {id:"d",type:"section",text:"Summary",typography:{font:"Inter",weight:700,size:11.9552,italic:false,spaceBefore:4.73,letterSpacing:0},dividerAfter:{color:"#175b83",widthPt:.5479,gapPt:7.81},children:[{id:"e",type:"paragraph",text:"Fictional editable source paragraph",typography:{font:"Inter",weight:400,size:9.9626,lineHeight:1.2,italic:false,letterSpacing:0},richText:[{text:"Fictional editable source paragraph",underline:true}]}]}
 ]};
 const [a,b,c,d]=draft.children,e=d.children![0],witness:NativeDisplayBaselines={firstId:a.id,nextId:b.id,firstSha256:firstDisplayNodeSha256(a),nextSha256:firstDisplayNodeSha256(b),documentSha256:nativeDisplayDocumentSha256(draft.design,draft.children),paper:"Letter",baseTopInsetMm:12.165,sourceFirstBaselinePt:55.4735,sourceNextBaselinePt:69.4212,authoredFlow:{basis:"literal-tex-flow",rows:[
  {blockId:c.id,blockSha256:firstDisplayNodeSha256(c),lineCount:1,sourcePitchPt:13.9477,basis:"literal-paragraph",sourceLineHeight:1.2},
  {blockId:d.id,blockSha256:firstDisplayNodeSha256(d),lineCount:1,sourcePitchPt:18.929,basis:"literal-section-entry"},
  {blockId:e.id,blockSha256:firstDisplayNodeSha256(e),lineCount:1,sourcePitchPt:26.8992,basis:"literal-section-exit",sourceLineHeight:1.2},
 ]}};
 const reviewed={...draft,design:{...draft.design,nativeDisplayBaselines:witness}},doc=storedEntries(encodeResumeDocx(reviewed).bytes).get("word/document.xml")!;
 const rows=[...doc.matchAll(/<w:p>.*?<\/w:p>/g)].map(m=>m[0]);
 assert.match(rows[2],/w:before="44" w:after="0" w:line="237" w:lineRule="auto"/);
 assert.match(rows[3],/w:before="105" w:after="0" w:line="233" w:lineRule="auto"/);
 assert.match(rows[4],/w:before="120" w:after="0" w:line="237" w:lineRule="auto"/);
 assert.match(rows[4],/<w:u w:val="single"/);assert.equal(latex(reviewed),latex(draft));
 assert.equal((rows[2].match(/<w:hyperlink /g)??[]).length,2);
 const unsupported=structuredClone(reviewed);unsupported.design.nativeDisplayBaselines!.authoredFlow!.rows[2].sourcePitchPt=9;
 const ordinary=storedEntries(encodeResumeDocx(unsupported).bytes).get("word/document.xml")!;
 assert.doesNotMatch(ordinary,/w:before="44" w:after="0" w:line="237"/);
 const stale=structuredClone(reviewed);stale.children[3].children![0].text="Changed";
 assert.equal(applicableNativeDisplayBaselines(stale),undefined);
 assert.equal(selectResumeExport(reviewed,{format:"docx",includeLinks:false,includeContact:true,includeImages:false}).draft.design.nativeDisplayBaselines,undefined);
 const wrongBoundary=structuredClone(reviewed);wrongBoundary.design.nativeDisplayBaselines!.authoredFlow!.rows[0].basis="literal-list-role-entry";
 assert.equal(applicableNativeDisplayBaselines(wrongBoundary),undefined);
 // Independent adopted-font lexical advance is relative to the same exact
 // current paragraph, not absolute source line positioning. It can coexist.
 const sameSource=structuredClone(reviewed),body=sameSource.children[3].children![0];body.richText=[{text:body.text}];
 const stamp=nativeDisplayDocumentSha256(sameSource.design,sameSource.children);
 sameSource.design.nativeDisplayBaselines!.documentSha256=stamp;
 sameSource.design.nativeDisplayBaselines!.authoredFlow!.rows[1].blockSha256=firstDisplayNodeSha256(sameSource.children[3]);
 sameSource.design.nativeDisplayBaselines!.authoredFlow!.rows[2].blockSha256=firstDisplayNodeSha256(body);
 sameSource.design.nativeAdvanceWitnesses={basis:"reviewed-adopted-font",documentSha256:stamp,rows:[{blockId:body.id,blockSha256:firstDisplayNodeSha256(body),font:"Inter",weight:400,italic:false,sizePt:9.9626,assetSha256:"e20fa0b4fd2dd26e4d14b3ac3cc922509c3a63fa5e910e90c614544aa042dd45",version:"4.001",tokens:[{start:0,end:10,sourceWidthPt:40,sourceAdvancePt:42}]}]};
 assert.ok(applicableNativeDisplayBaselines(sameSource));assert.ok(applicableNativeAdvanceWitnesses(sameSource));
 delete sameSource.design.nativeAdvanceWitnesses.basis;assert.equal(applicableNativeDisplayBaselines(sameSource),undefined);
});

test("Word exports custom tabWidth stop, emphasisFont, borderless links, contact, employer dates, linked detail, and dividers", () => {
  const draft: ResumeDraft = {
    id: "rich-word", folderId: "synthetic", name: "Rich fictional", revision: 1,
    design: {
      font: "Noto Sans", size: 10.5, gap: 5, paper: "A4", color: "#d05a42",
      marginTop: 10, marginBottom: 10, marginLeft: 10, marginRight: 10,
      typography: { emphasisFont: "Space Grotesk", underlineLinks: false, date: { font: "Noto Sans", size: 10.5, italic: true, color: "#000000" } },
    },
    children: [
      { id: "hdr", type: "header", text: "Casey Example", typography: { align: "center", size: 24, weight: 400, color: "#000000" } },
      { id: "cnt", type: "contact", text: "casey@example.test", typography: { align: "center", size: 10.5, color: "#000000" }, richText: [{ text: "casey@example.test", href: "mailto:casey@example.test", color: "#d05a42" }] },
      { id: "exp", type: "section", kind: "experience", text: "Experience", typography: { font: "Space Grotesk", size: 14, weight: 700, color: "#000000" }, dividerAfter: { color: "#000000", widthPt: 0.4, gapPt: 2 }, children: [
        { id: "emp", type: "experience", text: "Northwind Fictional", dates: "2022–2025", typography: { font: "Space Grotesk", size: 10.5, weight: 700, color: "#000000" }, children: [
          { id: "role", type: "role", text: "Lead Engineer", typography: { font: "Space Grotesk", size: 10.5, weight: 700, color: "#000000" }, children: [
            { id: "lst", type: "list", text: "", children: [
              { id: "b1", type: "bullet", text: "Built APIs.", typography: { font: "Noto Sans", size: 10.5, color: "#000000" }, richText: [{ text: "Built ", bold: true }, { text: "APIs." }] },
            ]},
          ]},
        ]},
      ]},
      { id: "proj", type: "paragraph", text: "Toolkit", trailingDetail: { text: "toolkit.example.test", href: "https://toolkit.example.test", typography: { font: "Noto Sans", size: 10.5, color: "#d05a42" } }, typography: { font: "Space Grotesk", size: 10.5, weight: 700, color: "#d05a42" } },
      { id: "kv", type: "paragraph", text: "Languages\tTypeScript, Go", typography: { font: "Noto Sans", size: 10.5, tabWidth: 97, color: "#000000" }, richText: [{ text: "Languages", bold: true }, { text: "\tTypeScript, Go" }] },
    ],
  };
  const { bytes, warnings } = encodeResumeDocx(draft);
  const entries = storedEntries(bytes);
  const doc = entries.get("word/document.xml")!;
  const rels = entries.get("word/_rels/document.xml.rels")!;
  assert.match(doc, /<w:tab w:val="left" w:pos="1940"\/>/);
  assert.match(doc, /<w:tab w:val="right" w:pos="/);
  assert.match(doc, /w:ascii="Space Grotesk"/);
  assert.match(doc, /Northwind Fictional/);
  assert.match(doc, /2022–2025/);
  assert.match(doc, /toolkit\.example\.test/);
  assert.match(rels, /https:\/\/toolkit\.example\.test/);
  assert.match(rels, /mailto:casey@example\.test/);
  assert.doesNotMatch(doc, /<w:u w:val="single"\/>/);
  assert.match(doc, /<w:bottom w:val="single"/);
  assert.ok(!warnings.some(w => /tab width/i.test(w)));
});

test("single-column reviewed imports with nativeDisplayBaselines enable proportional heading/body leading and border compensation", () => {
  const draft: ResumeDraft = {
    id: "single-reviewed", folderId: "folder", name: "Fictional", revision: 1,
    design: { font: "Inter", paper: "Letter", margin: 16, marginTop: 12.16, size: 11, gap: 14, color: "#175b83", align: "left", typography: { underlineLinks: false } },
    children: [
      { id: "a", type: "paragraph", text: "MIRA EXAMPLE", typography: { font: "Inter", weight: 700, size: 24.7871, lineHeight: 1.0198, italic: false } },
      { id: "b", type: "paragraph", text: "Platform Engineer", typography: { font: "Inter", weight: 400, size: 11.9552, lineHeight: 1.0198, spaceBefore: 0, italic: false } },
      {
        id: "s", type: "section", text: "Summary",
        typography: { font: "Inter", size: 11.9552, weight: 700, letterSpacing: 0, spaceBefore: 4.64, italic: false },
        dividerAfter: { color: "#175b83", widthPt: 0.548, gapPt: 7.809 },
        children: [
          { id: "p", type: "paragraph", text: "Backend engineer building reliable APIs.", typography: { font: "Inter", size: 9.9626, weight: 400, lineHeight: 1.15, spaceBefore: 6.7, italic: false } },
        ],
      },
    ],
  };
  const [a, b] = draft.children;
  const witness: NativeDisplayBaselines = {
    firstId: a.id, nextId: b.id,
    firstSha256: firstDisplayNodeSha256(a), nextSha256: firstDisplayNodeSha256(b),
    documentSha256: nativeDisplayDocumentSha256(draft.design, draft.children),
    paper: "Letter", baseTopInsetMm: 12.16,
    sourceFirstBaselinePt: 55.474, sourceNextBaselinePt: 69.422,
  };
  const reviewed = { ...draft, design: { ...draft.design, nativeDisplayBaselines: witness } };
  const plainPs = [...storedEntries(encodeResumeDocx(draft).bytes).get("word/document.xml")!.matchAll(/<w:p>.*?<\/w:p>/g)].map(m => m[0]);
  const revPs = [...storedEntries(encodeResumeDocx(reviewed).bytes).get("word/document.xml")!.matchAll(/<w:p>.*?<\/w:p>/g)].map(m => m[0]);
  assert.match(plainPs[2], /w:lineRule="atLeast"/);
  assert.match(plainPs[3], /w:lineRule="atLeast"/);
  assert.match(revPs[2], /w:lineRule="auto"/);
  assert.match(revPs[3], /w:lineRule="auto"/);
  const plainBefore = Number(/w:before="(\d+)"/.exec(plainPs[3])![1]);
  const revBefore = Number(/w:before="(\d+)"/.exec(revPs[3])![1]);
  assert.notEqual(revBefore, plainBefore);
});


