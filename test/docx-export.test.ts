import { cleanPortrait } from "../packages/word/portrait.ts";
import { selectResumeExport } from "../packages/domain/export-selection.ts";
import {test} from "node:test";
import assert from "node:assert/strict";
import {encodeResumeDocx} from "../packages/word/export.ts";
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
  for (const phrase of ["requests the Inter font","Fonts are not embedded","may substitute","Template positioning","Document text sizes","Custom date typography","Block-specific fonts","Custom list markers","unsupported link target"]) {
    assert.ok(warnings.includes(phrase),phrase);
  }
  const entries=storedEntries(output.bytes);
  assert.match(entries.get("word/document.xml")!,/Date detail/);
  assert.doesNotMatch(entries.get("word/_rels/document.xml.rels")!,/user:pass|example.org/);
  assert.match(entries.get("word/styles.xml")!,/w:ascii="Inter"/);
  assert.match(entries.get("word/document.xml")!,/w:tab w:val="right"/);
});
