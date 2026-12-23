import {inlineHeadingPairsForRegion} from "../domain/inline-heading.ts";
import {resolveTrailingDetailTypography} from "../domain/trailing-detail.ts";
import {applicableEditableFlowPlan,resolveEditableFlowPlan} from "../domain/flow-layout.ts";
import { cleanPortrait } from "./portrait.ts";
import {nativeBodyRelativeLeading,nativeDisplayRow,reviewedNativeDisplayLeading} from "./native-leading.ts";
import { plainInlineText, richTextForNode, safeHref } from "../domain/rich-text.ts";
import {resumeRowMetrics,resumeRowLeading} from "../domain/row-metrics.ts";
import { roleParts, supportsDateRow } from "../domain/role-parts.ts";
import type { ResumeDraft, ResumeNode, ResumeDesign, RichTextRun, Typography, ListStyle } from "../domain/types.ts";

const w = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const r = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const pr = "http://schemas.openxmlformats.org/package/2006/relationships";
const decl = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const enc = new TextEncoder();
const xml = (s: string) => s.toWellFormed().replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "\uFFFD").replace(/[&<>"']/g,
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

type DocxDraft = Pick<ResumeDraft,"children"|"design"|"photo">;
const bounded = (n: unknown, min:number, max:number) => typeof n === "number" && Number.isFinite(n) && n>=min && n<=max ? n : undefined;
const validColor = (color: unknown) => typeof color === "string" && /^#[0-9a-f]{6}$/i.test(color) ? color.slice(1).toUpperCase() : undefined;
const fontName = (value: unknown) => typeof value === "string" && value.trim() && value.length <= 100 ? value.trim() : undefined;
const fontsXml = (font:string) => `<w:rFonts w:ascii="${xml(font)}" w:hAnsi="${xml(font)}" w:eastAsia="${xml(font)}" w:cs="${xml(font)}"/>`;
const halfPt = (size:number) => Math.round(size*2);
const markerStyles = {bullet:"•",circle:"◦",square:"▪",dash:"–",decimal:"%1.",none:""} as const;
type Marker = keyof typeof markerStyles;
const markerOf = (value: unknown): Marker => typeof value === "string" && Object.hasOwn(markerStyles,value) ? value as Marker : "bullet";

function planResumeDocx(draft: DocxDraft) {
  const warnings = new Set<string>();
  const design = draft.design;
  const font = fontName(design.font) || "Arial";
  const families = new Set<string>([font]);
  if (design.layout) warnings.add("Template positioning and multi-column layouts are not reproduced; Word uses connected editable paragraphs.");
  // OOXML supports native text properties and paragraph flow, not the CSS grid or precise PDF geometry.
  warnings.add("Word uses native text flow, so exact spacing, alignment of long date labels and pagination may differ from the PDF.");
  const portrait = draft.photo ? cleanPortrait(draft.photo) : undefined;
  if (draft.photo && !portrait) warnings.add("Portrait omitted: only small baseline JPEGs without external resources are accepted.");
  const rels = new Map<string,string>();
  type List = {id:number; marker:Marker; style:ListStyle; level:number; markerAppearance?:string|null};
  const lists: List[] = [];
  const usedListIds = new Set<number>();
  const list = (style: ListStyle = {}, level=0): List => {
    if (level>8) warnings.add("List nesting beyond nine Word levels uses the last supported level.");
    const value = {id:lists.length+1,marker:markerOf(style.marker),style,level:Math.min(level,8)};
    lists.push(value);return value;
  };
  const margin = (mm: number | undefined) => {
    const n = mm ?? design.margin ?? 12;
    if (bounded(n,0,60) === undefined) warnings.add("An unsupported paper margin uses a 12 mm Word default.");
    return Math.round((bounded(n,0,60) ?? 12)*1440/25.4);
  };
  const width=design.paper==="A4" || design.paper===undefined?11906:12240, height=design.paper==="A4" || design.paper===undefined?16838:15840;
  const left=margin(design.marginLeft), right=margin(design.marginRight);
  const bodyWidth=Math.max(720,width-left-right);
  let tab=bodyWidth;
  const textRun=(text:string, properties="")=>`<w:r>${properties ? "<w:rPr>"+properties+"</w:rPr>" : ""}${text.split(/(\r\n?|\n|\t)/).filter(Boolean).map(token=>token==="\t"?"<w:tab/>":/^[\r\n]/.test(token)?"<w:br/>":`<w:t xml:space="preserve">${xml(token)}</w:t>`).join("")}</w:r>`;
  type ResolvedRun = {font:string;size:number;weight:number;color?:string;italic?:boolean;underline?:boolean;strike?:boolean;tracking?:number;emphasisFont?:string;underlineLinks?:boolean;linkColor?:string};
  const styled=(runs:readonly RichTextRun[], appearance:ResolvedRun)=>{
    // Adjacent marked runs with an identical target remain one clickable native hyperlink.
    const groups:{href?:string;runs:string[]}[]=[];
    for(const run of runs){
      const link = safeHref(run.href) || undefined;
      if (run.href && !link) warnings.add("An unsupported link target was kept as plain text.");
      if(run.spacePt!==undefined)warnings.add("Word retains reviewed fixed inline spacing as ordinary editable whitespace; its exact advance depends on the installed font and native layout.");
      const runSize=bounded(run.sizePt,6,60)??appearance.size;
      if(Math.abs(runSize-halfPt(runSize)/2)>1e-6)warnings.add("Word stores font sizes in half-point increments; sizes are rounded to the nearest valid half-point and may affect wrapping.");
      const runFont=run.bold && appearance.emphasisFont ? appearance.emphasisFont : appearance.font;
      families.add(runFont);
      const ink=validColor(run.color)??(link?(appearance.linkColor??appearance.color):appearance.color);
      const string=textRun(run.text,fontsXml(runFont)+
        ((run.bold || appearance.weight>=600)?"<w:b/>":'<w:b w:val="0"/>')+
        (run.italic||appearance.italic?"<w:i/>":'<w:i w:val="0"/>')+
        (run.strike||appearance.strike?"<w:strike/>":"")+
        (ink?`<w:color w:val="${ink}"/>`:"")+
        (appearance.tracking!==undefined?`<w:spacing w:val="${Math.round(appearance.tracking*20)}"/>`:"")+
        // CSS normal kerning and native TeX use the font's pair metrics.
        // Word stores a minimum kerning size in half points; 2 enables
        // the font's own kern rules throughout our supported 6..60pt range.
        // No artificial tracking or horizontal scaling is introduced.
        (!design.layout?'<w:kern w:val="2"/>':"")+
        `<w:sz w:val="${halfPt(runSize)}"/><w:szCs w:val="${halfPt(runSize)}"/>`+
        (run.underline||appearance.underline||(link&&appearance.underlineLinks!==false)?'<w:u w:val="single"/>':""));
      const previous=groups.at(-1);
      if(link&&previous?.href===link)previous.runs.push(string);else groups.push({href:link,runs:[string]});
    }
    return groups.map(group=>{
      const joined=group.runs.join("");
      if(!group.href)return joined;
      if(!rels.has(group.href)) rels.set(group.href,`rId${rels.size+3}`);
      return `<w:hyperlink r:id="${rels.get(group.href)}" w:history="1">${joined}</w:hyperlink>`;
    }).join("");
  };
  let hasVisibleParagraph=false,inlineSerial=0;
  let reviewedLeading:ReadonlyMap<string,number>=new Map();
  let reviewedBodyFlow=false;
  let pairs=new Map<string,ResumeNode>(),consumed=new Set<string>();
  const beginInlineRegion=(nodes:readonly ResumeNode[],allow=true)=>{
    pairs=allow?inlineHeadingPairsForRegion(nodes):new Map();consumed=new Set();
  };
  const renderNodes=(nodes:readonly ResumeNode[], inherited:Partial<ResumeDesign>, parentType:ResumeNode["type"]|undefined, parentTypography:Typography, inheritedList?:List):string=>{
    let siblingList:List|undefined;
    return nodes.map(node=>{
      if(node.hidden)return "";
      const settings={...inherited,...node.style};
      const typography={...parentTypography,...node.typography};
      const [scale,space,defaultWeight]=resumeRowMetrics[node.type]??resumeRowMetrics.paragraph;
      const bodySize=bounded(settings.size,6,60)??11;
      const size=bounded(typography.size,6,60) ?? (node.type==="header"? bounded(settings.nameSize,6,60)??Math.min(60,bodySize*scale):Math.min(60,bodySize*scale));
      const weight=bounded(typography.weight,100,900)??defaultWeight;
      if(typography.weight!==undefined && ![400,700].includes(typography.weight)) warnings.add("Word maps custom numeric font weights to regular or bold; intermediate font weights may differ.");
      const roleFont=fontName(typography.font)||fontName(settings.font)||font;
      families.add(roleFont);
      const accent=["section","subtitle","experience"].includes(node.type);
      const localColor=validColor(typography.color)??validColor(node.style?.color);
      const color=localColor??(accent?validColor(settings.color):!design.layout?(node.type==="contact"?"455B57":"172C29"):undefined);
      const alignment=typography.align||settings.align||"left";
      const jc=alignment==="justify"?"both":["left","center","right"].includes(alignment)?alignment:"left";
      if(typography.tabWidth!==undefined)warnings.add("Custom tab widths are not reproduced; actual text tabs use Word defaults and dated rows use a right tab stop.");
      const appearance:ResolvedRun={font:roleFont,size,weight,color,italic:typography.italic,underline:typography.underline,strike:typography.strike,tracking:bounded(typography.letterSpacing,-2,6)??(!design.layout?(node.type==="header"?-.035*size:node.type==="section"?-.02*size:undefined):undefined),emphasisFont:fontName(design.typography?.emphasisFont),underlineLinks:design.typography?.underlineLinks,linkColor:validColor(design.color)};
      if(node.style?.layout)warnings.add("Block-specific template positioning is not reproduced in Word.");
      if(node.style && ["paper","margin","marginTop","marginRight","marginBottom","marginLeft","typography"].some(key=>Object.hasOwn(node.style!,key)))warnings.add("Block-specific paper settings, margins and document typography use document-level Word settings.");
      let currentList=inheritedList;
      if(node.type==="list"){
        currentList=list({...inheritedList?.style,...node.listStyle},inheritedList?inheritedList.level+1:0);
      }
      if(node.type==="bullet" && !currentList){
        if(!siblingList || markerOf(node.listStyle?.marker)!==siblingList.marker) siblingList=list(node.listStyle);
        currentList=siblingList;
      } else if (node.type!=="bullet") siblingList=undefined;
      if(node.type==="bullet" && node.listStyle?.marker!==undefined && markerOf(node.listStyle.marker)!==currentList?.marker){
        warnings.add("Item-specific marker overrides in a native Word list use that list's marker to preserve numbering.");
      }
      const ls=node.type==="bullet"?{...currentList?.style,...node.listStyle}:undefined;

      const explicitBefore=bounded(node.typography?.spaceBefore,0,80)??bounded(ls?.gap,0,40);
      const before=explicitBefore??(hasVisibleParagraph?space*(bounded(settings.gap,0,40)??7):0);
      const line=bounded(typography.lineHeight,1,3)??(!design.layout?resumeRowLeading(node.type):undefined);
      let autoLeading=reviewedLeading.get(node.id);
      const style=node.type==="header"?"Title":node.type==="section"?"Heading1":node.type==="role"&&parentType==="experience"?"Heading3":
        ["subtitle","role","experience"].includes(node.type)?"Heading2":"Normal";
      let title=richTextForNode(node), details:RichTextRun[]=[];
      const heading=pairs.get(node.id);
      const hType=heading?.typography??{},hAlign=hType.align??design.align??"left";
      // Native "both" justification keeps the last paragraph line natural.
      // The attached heading has left inline run semantics, not a second
      // independently aligned paragraph or distributed last line.
      const inline=heading&&hAlign==="left"&&(alignment==="left"||alignment==="justify")?heading:undefined;
      const inlineRuns=inline?richTextForNode(inline):[];
      const headingSize=bounded(hType.size,6,60)??Math.min(60,(bounded(design.size,6,60)??11)*(resumeRowMetrics.section??resumeRowMetrics.paragraph)[0]);
      const headingWeight=bounded(hType.weight,100,900)??(resumeRowMetrics.section??resumeRowMetrics.paragraph)[2];
      const headingFont=fontName(hType.font)||fontName(design.font)||font;
      const headingAppearance:ResolvedRun={font:headingFont,size:headingSize,weight:headingWeight,color:validColor(hType.color)??validColor(design.color),italic:hType.italic,underline:hType.underline,strike:hType.strike,tracking:bounded(hType.letterSpacing,-2,6)??(!design.layout?-.02*headingSize:undefined),emphasisFont:appearance.emphasisFont,underlineLinks:appearance.underlineLinks,linkColor:appearance.linkColor};
      let inlineText="";
      if(inline){
        consumed.add(inline.id);const marker=++inlineSerial;
        inlineText=styled([{text:" "}],appearance)+`<w:bookmarkStart w:id="${marker}" w:name="ResumeAIInlineHeading${marker}"/>`+styled(inlineRuns,headingAppearance)+`<w:bookmarkEnd w:id="${marker}"/>`;
        warnings.add("An inline source section heading is an editable styled range rather than a separate outline paragraph; it can naturally wrap.");
      }
      if(consumed.has(node.id))title=[];
      if(supportsDateRow(node.type)){
        const role=roleParts(plainInlineText(title),title,node.dates);
        title=role.title; details=role.dates;
      }else if(node.dates?.trim()) details=[{text:node.dates.trim()}];
      const dated=details.length>0;
      // Legacy drafts may contain both. Render independent detail using
      // resolved paragraph appearance, never the date token or its font.
      const trailing:RichTextRun[]=node.trailingDetail?.text.trim()?[{text:node.trailingDetail.text.trim(),href:node.trailingDetail.href}]:[];
      const hasDetails=details.length>0||trailing.length>0;
      const detail=resolveTrailingDetailTypography(node.trailingDetail?.typography);
      const detailInk=validColor(detail.color);
      const detailAppearance:ResolvedRun={...appearance,font:detail.font??appearance.font,size:detail.size??appearance.size,
        weight:detail.weight??appearance.weight,italic:detail.italic??appearance.italic,
        color:detailInk??appearance.color,linkColor:detailInk??appearance.linkColor};
      if(trailing.length&&detail.weight!==undefined&&![400,700].includes(detail.weight))warnings.add("Word maps custom numeric font weights to regular or bold; intermediate font weights may differ.");
      const date=design.typography?.date;
      const dateFont=fontName(date?.font)||roleFont;
      const dateAppearance:ResolvedRun=dated?{...appearance,font:dateFont,size:bounded(date?.size,6,60)??size*.89,italic:date?.italic??true,weight:400,color:validColor(date?.color)??localColor??(!design.layout?"455B57":appearance.color)}:appearance;
      if(dated && date?.font)families.add(dateFont);
      // Match the editor's explicit standard bullet geometry as editable
      // paragraph indentation and a native numbering suffix tab. Preserve
      // numbering identity; unsupported nested/alternate/date rows keep Word's
      // natural list defaults instead of inventing offsets.
      let listIndent="";
      let listTab="";
      const customIndent=ls?.indent!==undefined||ls?.markerInset!==undefined;
      if(customIndent){
        const indent=bounded(ls?.indent,0,8)??1.15;
        const inset=bounded(ls?.markerInset,0,30)??size*.1;
        const left=Math.round(indent*size*20),markerLeft=Math.round(inset*20);
        if(currentList?.level===0&&currentList.marker==="bullet"&&markerOf(ls?.marker)==="bullet"&&!hasDetails&&
          (ls?.indent===undefined||bounded(ls.indent,0,8)!==undefined)&&
          (ls?.markerInset===undefined||bounded(ls.markerInset,0,30)!==undefined)&&
          left>markerLeft&&left<tab){
          listIndent=`<w:ind w:left="${left}" w:hanging="${left-markerLeft}"/>`;
          listTab=`<w:tabs><w:tab w:val="left" w:pos="${left}"/></w:tabs>`;
        }else warnings.add("Custom list indentation and marker inset use Word defaults for unsupported marker, nesting, detail or geometry.");
      }
      // Native editable paragraph border, not an image or a detached row.
      // Word stores width in eighth points and border distance in whole
      // points. A between border separates adjacent identical bordered
      // paragraphs (Word otherwise groups these into one shared border).
      let dividerXml="";
      const visibleDivider=consumed.has(node.id)?undefined:inline?.dividerAfter??node.dividerAfter;
      if(visibleDivider){
        const d=visibleDivider,ink=validColor(d.color),width=bounded(d.widthPt,.25,3),gap=bounded(d.gapPt,0,24);
        if(ink&&width!==undefined&&gap!==undefined&&["paragraph","section","header","subtitle"].includes(node.type)&&
          title.some(r=>r.text.trim())&&!hasDetails&&!node.trailingDetail){
          const sz=Math.round(width*8),space=Math.round(gap);
          const attrs=`w:val="single" w:sz="${sz}" w:space="${space}" w:color="${ink}"`;
          dividerXml=`<w:pBdr><w:bottom ${attrs}/><w:between ${attrs}/></w:pBdr>`;
          warnings.add("Word renders source dividers as native paragraph borders; exact border positioning and pagination may differ.");
          if(Math.abs(width-sz/8)>1e-6||Math.abs(gap-space)>1e-6)warnings.add("Word divider widths round to eighth points and border gaps round to whole points.");
        }else warnings.add("Unsupported source divider geometry was omitted from Word.");
      }
      // Formatting the native paragraph mark prevents the receiving Word
      // engine from silently using the 11pt document default for empty
      // marks and list labels. No exact line height is forced; native
      // larger glyph boxes and edited contents can still reflow.
      if(autoLeading===undefined&&reviewedBodyFlow&&["paragraph","bullet"].includes(node.type)&&
        !node.children?.length&&!inline&&!hasDetails&&!visibleDivider&&!node.typography?.tabWidth&&
        (weight===400||weight===700)&&!appearance.underline&&!appearance.strike&&
        bounded(node.typography?.lineHeight,1.1,1.5)!==undefined&&
        (node.type!=="bullet"||currentList?.level===0&&currentList.marker==="bullet"&&markerOf(ls?.marker)==="bullet")&&
        title.length&&title.every(run=>!run.spacePt&&!run.underline&&!run.strike&&
          (run.sizePt===undefined||run.sizePt===size)&&(!run.bold||weight===700)&&
          (!run.italic||Boolean(appearance.italic))&&(!run.bold||!appearance.emphasisFont||appearance.emphasisFont===roleFont)&&
          (!run.href||appearance.underlineLinks===false))){
        autoLeading=nativeBodyRelativeLeading({
          text:title.map(run=>run.text).join("")+(node.type==="bullet"?" •":""),
          family:roleFont,sizePt:size,weight,italic:Boolean(appearance.italic),trackingPt:appearance.tracking,
        },node.typography!.lineHeight!);
        if(autoLeading!==undefined)warnings.add("Explicit reviewed body line pitch uses editable native proportional spacing where the verified static face and current glyph heights support it; substituted fonts or later edits may change line spacing.");
      }
      const markerInk=node.type==="bullet"?(validColor(ls?.color)??(!design.layout?validColor(design.color):undefined)):undefined;
      const baseInk=markerInk??color;
      const markPr=fontsXml(roleFont)+
        (weight>=600?"<w:b/>":'<w:b w:val="0"/>')+
        (typography.italic?"<w:i/>":'<w:i w:val="0"/>')+
        (baseInk?`<w:color w:val="${baseInk}"/>`:"")+
        `<w:sz w:val="${halfPt(size)}"/><w:szCs w:val="${halfPt(size)}"/>`;
      const props=`<w:pStyle w:val="${style}"/>`+
        (node.pageBreakBefore?"<w:pageBreakBefore/>":"")+
        (node.type==="bullet" && currentList ? `<w:numPr><w:ilvl w:val="${currentList.level}"/><w:numId w:val="${currentList.id}"/></w:numPr>`:"")+
        dividerXml+
        (hasDetails?`<w:tabs><w:tab w:val="right" w:pos="${tab}"/></w:tabs>`:listTab)+
        `<w:spacing w:before="${Math.round(before*20)}" w:after="0"${autoLeading!==undefined?` w:line="${autoLeading}" w:lineRule="auto"`:line!==undefined?` w:line="${Math.round(Math.max(size*line,inline?headingSize*(bounded(hType.lineHeight,1,3)??resumeRowLeading("section")):0)*20)}" w:lineRule="atLeast"`:""}/>${listIndent}<w:jc w:val="${jc}"/>`;
      const visible=title.some(r=>r.text.trim())||hasDetails;
      if(visible)hasVisibleParagraph=true;
      if(visible && node.type==="bullet" && currentList){
        usedListIds.add(currentList.id);
        if(currentList.markerAppearance===undefined)currentList.markerAppearance=markPr;
        else if(currentList.markerAppearance!==markPr){
          currentList.markerAppearance=null;
          warnings.add("Mixed list marker typography uses native paragraph mark formatting; the receiving Word application may substitute marker styling.");
        }
      }
      const p=visible ? `<w:p><w:pPr>${props}<w:rPr>${markPr}</w:rPr></w:pPr>${styled(title,appearance)}${inlineText}${hasDetails?"<w:r><w:tab/></w:r>"+styled(details,dateAppearance)+(dated&&trailing.length?styled([{text:" · "}],appearance):"")+styled(trailing,detailAppearance):""}</w:p>`:"";
      const sharesStyle=node.type==="section"||node.type==="header";
      return p+renderNodes(node.children??[],sharesStyle?settings:inherited,node.type,sharesStyle?typography:parentTypography,currentList);
    }).join("");
  };
  const picture = portrait ? (() => {
    const ns = "http://schemas.openxmlformats.org/drawingml/2006/";
    const factor = 812800 / Math.max(portrait.width, portrait.height);
    const cx = Math.round(portrait.width*factor), cy = Math.round(portrait.height*factor);
    return `<w:p><w:r><w:drawing><wp:inline xmlns:wp="${ns}wordprocessingDrawing" xmlns:a="${ns}main" xmlns:pic="${ns}picture" distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="1" name="Portrait" descr="Resume portrait"/><a:graphic><a:graphicData uri="${ns}picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="0" name="Portrait.jpg"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rIdPortrait"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
  })() : "";
  // Embed the image once as a native inline shape, not as a page screenshot.
  // The first visible header is its natural location; absent a header, put it before other content.
  const firstHeader=draft.children.findIndex(n=>n.type==="header"&&!n.hidden&&n.text.trim());
  hasVisibleParagraph=Boolean(picture&&firstHeader<0);
  const pageProps=(topInsetMm=design.marginTop)=>`<w:pgSz w:w="${width}" w:h="${height}"/><w:pgMar w:top="${margin(topInsetMm)}" w:right="${right}" w:bottom="${margin(design.marginBottom)}" w:left="${left}" w:header="0" w:footer="0" w:gutter="0"/>`;
  type NativeColumns={left:number;right:number;gutter:number};
  const sectionProps=(start:"nextPage"|"continuous",columns?:NativeColumns,topInsetMm?:number)=>
    `<w:sectPr><w:type w:val="${start}"/>${pageProps(topInsetMm)}${columns?
      `<w:cols w:num="2" w:equalWidth="0" w:space="${columns.gutter}"><w:col w:w="${columns.left}" w:space="${columns.gutter}"/><w:col w:w="${columns.right}" w:space="0"/></w:cols>`:
      '<w:cols w:num="1"/>'}</w:sectPr>`;
  const plan=applicableEditableFlowPlan(draft),segments=plan&&resolveEditableFlowPlan(draft.children,plan);
  // Section marks live in the last real paragraph, not an extra blank
  // text box or a forced-height table. No manual page fitting: Word can
  // reflow each natural column before advancing to the next reviewed page.
  const sections:{body:string;props:string}[]=[];
  const visibleText=(nodes:readonly ResumeNode[]):boolean=>nodes.some(n=>!n.hidden&&
    (richTextForNode(n).some(r=>r.text.trim())||!!n.dates?.trim()||!!n.trailingDetail?.text.trim()||visibleText(n.children??[])));
  const complete=segments?.every(segment=>segment.mode==="single"?visibleText(segment.main):
    visibleText(segment.left)&&visibleText(segment.right)&&(!segment.lead.length||visibleText(segment.lead)));
  const renderRange=(nodes:readonly ResumeNode[],available:number,hasPrior:boolean,suppressBreak:boolean,allowInline=true,leading:ReadonlyMap<string,number>=new Map())=>{
    tab=available;hasVisibleParagraph=hasPrior;reviewedLeading=leading;reviewedBodyFlow=true;
    beginInlineRegion(nodes,allowInline);
    return renderNodes(nodes.map((n,i)=>i===0&&suppressBreak&&n.pageBreakBefore?{...n,pageBreakBefore:false}:n),design,undefined,{});
  };
  if(segments&&complete){
    for(const segment of segments){
      const gutter=segment.mode==="columns"?Math.round(segment.gutterPt*20):0;
      const leftWidth=segment.mode==="columns"?Math.round((bodyWidth-gutter)*segment.leftFraction):bodyWidth;
      const rightWidth=bodyWidth-gutter-leftWidth;
      const panel=segment.mode==="columns"?segment.leftPanel:undefined;
      const padding=panel?.paddingPt.map(n=>Math.round(n*20));
      const leftInner=leftWidth-(padding?padding[1]+padding[3]:0);
      // Right-first geometry would need bidirectional column flow, which
      // changes more than layout in Word. Keep the exact canonical reading
      // order and reviewed page boundary in a native one-column section.
      if(segment.mode==="single"||segment.readingOrder!=="left-first"||leftWidth<720||rightWidth<720||(panel&&leftInner<480)){
        if(segment.mode==="columns")warnings.add("This reviewed column geometry or reading direction uses a single editable Word column in source reading order.");
        sections.push({body:renderRange(segment.reading,bodyWidth,false,segment.newPage,segment.mode==="single"),props:sectionProps("nextPage",undefined,segment.mode==="single"?segment.topInsetMm:undefined)});
        continue;
      }
      warnings.add("Reviewed source columns use editable Word sections and column breaks; native reflow may change page boundaries.");
      const hasLead=segment.lead.length>0;
      if(hasLead){
        const leading=new Map<string,number>();
        // applicableEditableFlowPlan has already verified the token against
        // the exact selected root nodes and design, stripping stale tokens.
        // The browser correction itself is not a Word spacing value: derive
        // native editable relative line spacing from measured source baselines.
        const token=segment.firstDisplayBox,firstNode=segment.lead[0],nextNode=segment.lead[1];
        if(token&&firstNode&&nextNode){
          const a=nativeDisplayRow(firstNode,design),b=nativeDisplayRow(nextNode,design);
          const firstBefore=bounded(firstNode.typography?.spaceBefore,0,80)??0;
          const nextBefore=bounded(nextNode.typography?.spaceBefore,0,80)??
            (resumeRowMetrics[nextNode.type]??resumeRowMetrics.paragraph)[1]*(bounded(nextNode.style?.gap??design.gap,0,40)??7);
          const nativeInset=segment.topInsetMm??design.marginTop??design.margin??12;
          const projected=a&&b&&firstBefore===0&&Math.abs(token.baseTopInsetMm-nativeInset)<.001?
            reviewedNativeDisplayLeading(token,a,b,bodyWidth/20,nextBefore):undefined;
          if(projected){
            leading.set(firstNode.id,projected.first);leading.set(nextNode.id,projected.next);
            warnings.add("The reviewed single-line display pair uses native proportional line spacing to preserve source baselines. Installed font substitution or future edits in Word can change wrapping; adjust paragraph line spacing if needed.");
          }else warnings.add("Reviewed compact display spacing was not safe in this Word projection; normal editable leading is retained.");
        }
        sections.push({body:renderRange(segment.lead,bodyWidth,false,segment.newPage,true,leading),props:sectionProps("nextPage",undefined,segment.topInsetMm)});
      }
      let first=renderRange(segment.left,leftInner,hasLead,segment.newPage&&!hasLead);
      if(panel&&padding){
        // Native one-cell table is an editable, natural-height block inside
        // the left Word column. Cell shading covers its actual content and
        // positive reviewed edge padding, not a page-relative rectangle.
        // No row height, positioning, overlay or noneditable screenshot.
        const [top,right,bottom,left]=padding;
        // Inline Word tables align the first cell's text at the column
        // margin when unindented. Offset by that cell's authored leading
        // padding so the *outer* shaded panel aligns to the column edge;
        // padding itself and native column widths remain unchanged.
        const edges=(vals:number[])=>["top","left","bottom","right"].map((edge,i)=>
          `<w:${edge} w:w="${vals[i]}" w:type="dxa"/>`).join("");
        const borders=["top","left","bottom","right","insideH","insideV"].map(edge=>`<w:${edge} w:val="nil"/>`).join("");
        first=`<w:tbl><w:tblPr><w:tblW w:w="${leftWidth}" w:type="dxa"/><w:tblInd w:w="${left}" w:type="dxa"/><w:tblBorders>${borders}</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar>${edges([0,0,0,0])}</w:tblCellMar></w:tblPr><w:tblGrid><w:gridCol w:w="${leftWidth}"/></w:tblGrid><w:tr><w:tc><w:tcPr><w:tcW w:w="${leftWidth}" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="${panel.color.slice(1).toUpperCase()}"/><w:tcMar>${edges([top,left,bottom,right])}</w:tcMar></w:tcPr>${first}</w:tc></w:tr></w:tbl>`;
        const externalStart=Math.round((panel.startPt??0)*20);
        // An empty native paragraph is a normal-flow spacer *before* the
        // shaded table. It has no runs or glyphs to clip, no visible text,
        // no floating position, and zero before/after paragraph spacing.
        if(Math.abs((panel.startPt??0)-externalStart/20)>1e-6)warnings.add("Word exterior panel spacing is rounded to the nearest twentieth of a point.");
        if(externalStart>0)first=`<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="${externalStart}" w:lineRule="exact"/></w:pPr></w:p>`+first;
        warnings.add("Word renders the reviewed panel as a native shaded editable cell with natural height; pagination and cell spacing may differ.");
        if(panel.paddingPt.some((n,i)=>Math.abs(n-padding[i]/20)>1e-6))warnings.add("Word panel padding is rounded to the nearest twentieth of a point.");
      }
      const second=renderRange(segment.right,rightWidth,hasLead,false);
      // The explicit column break is part of the first real right-column
      // paragraph. It preserves the canonical order and native text edits.
      const columnBreak='<w:r><w:br w:type="column"/></w:r>';
      const next=second.replace("</w:pPr>","</w:pPr>"+columnBreak);
      sections.push({body:first+next,props:sectionProps(hasLead?"continuous":"nextPage",{left:leftWidth,right:rightWidth,gutter},segment.topInsetMm)});
    }
  }else if(design.flowPlan)warnings.add("Reviewed source flow no longer matches the complete visible structure or contains an empty region; Word uses normal editable flow.");
  let body:string,finalSection:string;
  if(sections.length){
    const preceding=sections.slice(0,-1).map(section=>{
      const last=section.body.lastIndexOf("</w:pPr>");
      return section.body.slice(0,last)+section.props+section.body.slice(last);
    });
    body=preceding.join("")+sections.at(-1)!.body;
    finalSection=sections.at(-1)!.props;
  }else{
    tab=bodyWidth;hasVisibleParagraph=Boolean(picture&&firstHeader<0);
    beginInlineRegion(draft.children,!picture&&!design.flowPlan&&!design.layout);
    body=(!picture ? renderNodes(draft.children,design,undefined,{}) : firstHeader<0
      ? picture+renderNodes(draft.children,design,undefined,{})
      : renderNodes(draft.children.slice(0,firstHeader+1),design,undefined,{})+picture+renderNodes(draft.children.slice(firstHeader+1),design,undefined,{})) || "<w:p/>";
    finalSection=`<w:sectPr>${pageProps()}</w:sectPr>`;
  }
  const doc=`<w:document xmlns:w="${w}" xmlns:r="${r}"><w:body>${body}${finalSection}</w:body></w:document>`;
  const styles=`<w:styles xmlns:w="${w}"><w:docDefaults><w:rPrDefault><w:rPr>${fontsXml(font)}<w:sz w:val="22"/></w:rPr></w:rPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style><w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:pPr><w:keepNext/></w:pPr><w:rPr><w:b/><w:sz w:val="36"/></w:rPr></w:style>${[1,2,3].map(i=>`<w:style w:type="paragraph" w:styleId="Heading${i}"><w:name w:val="heading ${i}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:pPr><w:keepNext/><w:outlineLvl w:val="${i-1}"/></w:pPr><w:rPr><w:b/></w:rPr></w:style>`).join("")}</w:styles>`;
  const activeLists=lists.filter(l=>usedListIds.has(l.id));
  const numbering=`<w:numbering xmlns:w="${w}">${activeLists.map(l=>{
    const marker=l.marker, color=validColor(l.style.color);
    const format=marker==="decimal"?"decimal":marker==="none"?"none":"bullet";
    const indent=marker==="none"?0:marker==="decimal"?480:360;
    const levels=Array.from({length:l.level+1},(_,level)=> {
      const inset=360*level+indent;
      const label=marker==="decimal"?`%${level+1}.`:markerStyles[marker];
      return `<w:lvl w:ilvl="${level}"><w:start w:val="1"/><w:numFmt w:val="${format}"/><w:lvlText w:val="${label}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${inset}" w:hanging="${indent?180:0}"/></w:pPr>${level===l.level&&l.markerAppearance?`<w:rPr>${l.markerAppearance}</w:rPr>`:color?`<w:rPr><w:color w:val="${color}"/></w:rPr>`:""}</w:lvl>`;
    }).join("");
    return `<w:abstractNum w:abstractNumId="${l.id}"><w:multiLevelType w:val="${l.level?"multilevel":"singleLevel"}"/>${levels}</w:abstractNum>`;
  }).join("")}${activeLists.map(l=>`<w:num w:numId="${l.id}"><w:abstractNumId w:val="${l.id}"/></w:num>`).join("")}</w:numbering>`;
  const ct="http://schemas.openxmlformats.org/package/2006/content-types";
  const entries: Record<string,string> = {
    "[Content_Types].xml": `<Types xmlns="${ct}"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${portrait?'<Default Extension="jpg" ContentType="image/jpeg"/>':""}${["document","styles",...(activeLists.length?["numbering"]:[])].map(k=>`<Override PartName="/word/${k}.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.${k==="document"?"document.main":k}+xml"/>`).join("")}</Types>`,
    "_rels/.rels": `<Relationships xmlns="${pr}"><Relationship Id="rId1" Type="${r}/officeDocument" Target="word/document.xml"/></Relationships>`,
    "word/document.xml":doc,"word/styles.xml":styles,...(activeLists.length?{"word/numbering.xml":numbering}:{}),
    "word/_rels/document.xml.rels":`<Relationships xmlns="${pr}"><Relationship Id="rId1" Type="${r}/styles" Target="styles.xml"/>${activeLists.length?`<Relationship Id="rId2" Type="${r}/numbering" Target="numbering.xml"/>`:""}${portrait?`<Relationship Id="rIdPortrait" Type="${r}/image" Target="media/portrait.jpg"/>`:""}${Array.from(rels,([url,id])=>`<Relationship Id="${id}" Type="${r}/hyperlink" Target="${xml(url)}" TargetMode="External"/>`).join("")}</Relationships>`,
  };
  const parts: Record<string,Uint8Array> = Object.fromEntries(Object.entries(entries).map(([key,value])=>[key,enc.encode(decl+value)]));
  if (portrait) parts["word/media/portrait.jpg"] = portrait.bytes;
  for (const family of families) warnings.add(`Word requests the ${family} font. Fonts are not embedded; Word may substitute an installed font. Actual substitution and pagination depend on the receiving application.`);
  return {parts,warnings:[...warnings]};
}

/** Pure preflight on the exact selected snapshot; does not package or download. */
export function inspectResumeDocx(draft:DocxDraft): string[] { return planResumeDocx(draft).warnings; }

/** Serialize only an already-authorized, explicitly selected snapshot. */
export function encodeResumeDocx(draft:DocxDraft) {
  const {parts,warnings}=planResumeDocx(draft);
  return {bytes:zip(parts),warnings};
}
