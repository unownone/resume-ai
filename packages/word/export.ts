import { cleanPortrait } from "./portrait.ts";
import { richTextForNode, safeHref } from "../domain/rich-text.ts";
import type { ResumeDraft, ResumeNode } from "../domain/types.ts";

const w = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const r = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const pr = "http://schemas.openxmlformats.org/package/2006/relationships";
const decl = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const enc = new TextEncoder();
const xml = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "\uFFFD").replace(/[&<>"']/g,
  c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&apos;"})[c]!);

function zip(entries: Record<string,Uint8Array>): Uint8Array {
  const local: Uint8Array[] = [], central: Uint8Array[] = [];
  let offset = 0, size = 0;
  const bytes = (n: number) => new Uint8Array(n);
  const view = (a: Uint8Array) => new DataView(a.buffer);
  for (const [name, value] of Object.entries(entries)) {
    const data = value, path = enc.encode(name);
    let crc = -1;
    for (const byte of data) {
      crc ^= byte;
      for (let i=0; i<8; i++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
    crc = (~crc) >>> 0;
    const l = bytes(30 + path.length), lv=view(l);
    lv.setUint32(0,0x04034b50,true); lv.setUint16(4,20,true); lv.setUint16(12,33,true);
    lv.setUint32(14,crc,true); lv.setUint32(18,data.length,true); lv.setUint32(22,data.length,true);
    lv.setUint16(26,path.length,true); l.set(path,30);
    const c=bytes(46+path.length), cv=view(c);
    cv.setUint32(0,0x02014b50,true); cv.setUint16(4,20,true); c.set(l.subarray(4,28),6);
    cv.setUint32(42,offset,true); c.set(path,46);
    local.push(l,data); central.push(c); offset += l.length + data.length; size += c.length;
  }
  const end=bytes(22), ev=view(end);
  ev.setUint32(0,0x06054b50,true); ev.setUint16(8,central.length,true); ev.setUint16(10,central.length,true);
  ev.setUint32(12,size,true); ev.setUint32(16,offset,true);
  const out=bytes(offset+size+end.length);
  let cursor=0;
  for (const part of [...local,...central,end]) {out.set(part,cursor);cursor+=part.length;}
  return out;
}

export const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

/** Serialize only an already-authorized, explicitly selected snapshot. */
export function encodeResumeDocx(draft: Pick<ResumeDraft,"children"|"design"|"photo">) {
  const warnings = new Set<string>();
  const design = draft.design;
  const font = design.font || "Arial";
  warnings.add(`Word requests the ${font} font. Fonts are not embedded; Word may substitute an installed font. Actual substitution and pagination depend on the receiving application.`);
  if (design.layout) warnings.add("Template positioning and multi-column layouts are not reproduced; Word uses connected editable paragraphs.");
  if (design.size !== undefined || design.nameSize !== undefined || design.gap !== undefined || design.align !== undefined || design.color !== undefined) warnings.add("Document text sizes, spacing, alignment and accent colors use editable Word style defaults.");
  if (design.typography) warnings.add("Custom date typography, emphasis fonts and link decoration use editable Word defaults.");
  const portrait = draft.photo ? cleanPortrait(draft.photo) : undefined;
  if (draft.photo && !portrait) warnings.add("Portrait omitted: only small baseline JPEGs without external resources are accepted.");
  const rels = new Map<string,string>();
  const lists: {id:number; decimal:boolean}[] = [];
  const margin = (mm: number | undefined) => {
    const n = mm ?? draft.design.margin ?? 12;
    return Math.round((Number.isFinite(n) && n>=0 && n<=75 ? n : 12)*1440/25.4);
  };
  const width=draft.design.paper==="A4"?11906:12240, height=draft.design.paper==="A4"?16838:15840;
  const left=margin(draft.design.marginLeft), right=margin(draft.design.marginRight);
  const tab=Math.max(720,width-left-right);
  const textRun=(text:string, properties="")=>`<w:r>${properties ? "<w:rPr>"+properties+"</w:rPr>" : ""}${text.split(/\r\n?|\n/).map((line,i)=>(i?"<w:br/>":"")+`<w:t xml:space="preserve">${xml(line)}</w:t>`).join("")}</w:r>`;
  const styled=(run:{text:string;href?:string;bold?:boolean;italic?:boolean;underline?:boolean;strike?:boolean})=>{
    const link = safeHref(run.href) || undefined;
    if (run.href && !link) warnings.add("An unsupported link target was kept as plain text.");
    const string=textRun(run.text,(run.bold?"<w:b/>":"")+(run.italic?"<w:i/>":"")+(run.underline||link?'<w:u w:val="single"/>':"")+(run.strike?"<w:strike/>":""));
    if(!link) return string;
    if(!rels.has(link)) rels.set(link,`rId${rels.size+3}`);
    return `<w:hyperlink r:id="${rels.get(link)}">${string}</w:hyperlink>`;
  };
  const render=(node:ResumeNode, list?:number): string=>{
    if(node.hidden) return "";
    let listId=list;
    if(node.type==="list"){listId=lists.length+1; lists.push({id:listId,decimal:node.listStyle?.marker==="decimal"});}
    if(node.type==="bullet" && !listId){listId=lists.length+1;lists.push({id:listId,decimal:false});}
    if(node.style||node.typography) warnings.add("Block-specific fonts, size, color, alignment, tracking, spacing and text decorations use editable Word defaults; inline emphasis remains supported.");
    const marker=node.listStyle?.marker;
    if (node.listStyle && ((marker !== undefined && marker !== "bullet" && marker !== "decimal") || node.listStyle.indent !== undefined || node.listStyle.markerInset !== undefined || node.listStyle.gap !== undefined || node.listStyle.color !== undefined)) warnings.add("Custom list markers, indentation, spacing and marker colors use Word defaults; native bullet and decimal lists are supported.");
    const style=node.type==="header"?"Title":node.type==="section"?"Heading1":
      ["subtitle","role","experience"].includes(node.type)?"Heading2":"Normal";
    const runs=richTextForNode(node).map(styled).join("") || textRun(node.text);
    const date=node.trailingDetail ?? (node.dates?{text:node.dates}:undefined);
    const props=`<w:pStyle w:val="${style}"/>`+
      (node.pageBreakBefore?"<w:pageBreakBefore/>":"")+
      (node.type==="bullet" ? `<w:numPr><w:ilvl w:val="0"/><w:numId w:val="${listId}"/></w:numPr>`:"")+
      (date?`<w:tabs><w:tab w:val="right" w:pos="${tab}"/></w:tabs>`:"");
    const p=(node.type!=="list"||node.text) ? `<w:p><w:pPr>${props}</w:pPr>${runs}${date?"<w:r><w:tab/></w:r>"+styled(date):""}</w:p>`:"";
    return p+(node.children??[]).map(child=>render(child,listId)).join("");
  };
  const picture = portrait ? (() => {
    const ns = "http://schemas.openxmlformats.org/drawingml/2006/";
    const factor = 812800 / Math.max(portrait.width, portrait.height);
    const cx = Math.round(portrait.width*factor), cy = Math.round(portrait.height*factor);
    return `<w:p><w:r><w:drawing><wp:inline xmlns:wp="${ns}wordprocessingDrawing" xmlns:a="${ns}main" xmlns:pic="${ns}picture" distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="1" name="Portrait" descr="Resume portrait"/><a:graphic><a:graphicData uri="${ns}picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="0" name="Portrait.jpg"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rIdPortrait"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
  })() : "";
  let attached = false;
  const body=(draft.children.map(node => {
    const block = render(node);
    if (picture && !attached && block && node.type === "header") { attached = true; return block + picture; }
    return block;
  }).join("") + (attached ? "" : picture)) || "<w:p/>";
  const doc=`<w:document xmlns:w="${w}" xmlns:r="${r}"><w:body>${body}<w:sectPr><w:pgSz w:w="${width}" w:h="${height}"/><w:pgMar w:top="${margin(draft.design.marginTop)}" w:right="${right}" w:bottom="${margin(draft.design.marginBottom)}" w:left="${left}" w:header="0" w:footer="0" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  const styles=`<w:styles xmlns:w="${w}"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${xml(font)}" w:hAnsi="${xml(font)}"/></w:rPr></w:rPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style><w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:rPr><w:b/><w:sz w:val="36"/></w:rPr></w:style>${[1,2].map(i=>`<w:style w:type="paragraph" w:styleId="Heading${i}"><w:name w:val="heading ${i}"/><w:basedOn w:val="Normal"/><w:pPr><w:keepNext/><w:outlineLvl w:val="${i-1}"/></w:pPr><w:rPr><w:b/></w:rPr></w:style>`).join("")}</w:styles>`;
  const numbering=`<w:numbering xmlns:w="${w}">${[false,true].map((decimal,i)=>`<w:abstractNum w:abstractNumId="${i}"><w:multiLevelType w:val="singleLevel"/><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="${decimal?"decimal":"bullet"}"/><w:lvlText w:val="${decimal?"%1.":"•"}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="360" w:hanging="180"/></w:pPr></w:lvl></w:abstractNum>`).join("")}${lists.map(l=>`<w:num w:numId="${l.id}"><w:abstractNumId w:val="${l.decimal?1:0}"/></w:num>`).join("")}</w:numbering>`;
  const ct="http://schemas.openxmlformats.org/package/2006/content-types";
  const entries: Record<string,string> = {
    "[Content_Types].xml": `<Types xmlns="${ct}"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${portrait?'<Default Extension="jpg" ContentType="image/jpeg"/>':""}${["document","styles","numbering"].map(k=>`<Override PartName="/word/${k}.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.${k==="document"?"document.main":k}+xml"/>`).join("")}</Types>`,
    "_rels/.rels": `<Relationships xmlns="${pr}"><Relationship Id="rId1" Type="${r}/officeDocument" Target="word/document.xml"/></Relationships>`,
    "word/document.xml":doc,"word/styles.xml":styles,"word/numbering.xml":numbering,
    "word/_rels/document.xml.rels":`<Relationships xmlns="${pr}"><Relationship Id="rId1" Type="${r}/styles" Target="styles.xml"/><Relationship Id="rId2" Type="${r}/numbering" Target="numbering.xml"/>${portrait?`<Relationship Id="rIdPortrait" Type="${r}/image" Target="media/portrait.jpg"/>`:""}${Array.from(rels,([url,id])=>`<Relationship Id="${id}" Type="${r}/hyperlink" Target="${xml(url)}" TargetMode="External"/>`).join("")}</Relationships>`,
  };
  const parts: Record<string,Uint8Array> = Object.fromEntries(Object.entries(entries).map(([key,value])=>[key,enc.encode(decl+value)]));
  if (portrait) parts["word/media/portrait.jpg"] = portrait.bytes;
  return { bytes: zip(parts), warnings: [...warnings] };
}
