import {planOpenNaturalPrefix} from "./tex-open-natural-prefix.ts";
import {planAdoptedTexSentenceGaps} from "./tex-sentence-gaps.ts";
import {planNativeTexSentenceAdvance} from "./native-tex-sentence.ts";
import {planAdoptedTexLinkedBullet} from "./tex-linked-bullet.ts";
import {inlineHeadingPairsForRegion} from "../domain/inline-heading.ts";
import {resolveTrailingDetailTypography} from "../domain/trailing-detail.ts";
import {applicableEditableFlowPlan,resolveEditableFlowPlan,applicableNativeDisplayBaselines,applicableNativeAdvanceWitnesses,nativeExplicitAdvanceBlanks,applicableNativeMixedBaselines,applicableNativePitchWitness,applicableNativeAuthoredRegions,applicableNativePdfAdjacent,applicableNativeStyledBlanks,nativeStyledBulletRuns,type NativeAuthoredRightEntry} from "../domain/flow-layout.ts";
import { cleanPortrait } from "./portrait.ts";
import {nativeBodyRelativeLeading,nativeHeadingRelativeLeading,nativeInlineHeadingRelativeLeading,nativeVerifiedStaticRow,nativeBorderAdjacentBefore,nativeCumulativePitchLeading,nativeDisplayRow,reviewedNativeDisplayLeading,reviewedNativeThirdLeading,reviewedNativeAuthoredFlow,reviewedNativeAuthoredRegion,nativeMixedAdjacentLeading,nativeMixedEntryBefore,nativeMixedExitBefore,nativeAuthoredRightExitBefore,nativeAdjacentGeometry,nativeAdoptedBoldTitleFits,nativePdfAdjacentBefore,type NativeAdjacentGeometry} from "./native-leading.ts";
import {addHistoricalWordParts,historicalWordRequest,historicalWordRequirements,nativeWordFontName,wordHistoricalFamily,WORD_EXPORT_MAX_BYTES,loadHistoricalWordAssets,type HistoricalWordAssets,type HistoricalWordFace} from "./historical-fonts.ts";
import {zipSync} from "fflate";
import {planAdoptedTexMarkedRagged} from "./tex-marked-ragged.ts";
import {modelAdoptedTexFirstpass} from "./tex-firstpass-glue.ts";
import {loadNativeAdvanceFace,planNativeAdvanceFragments,nativeAdvanceVersion,adoptedNaturalBulletCrossesWidth,planNativeSourceTitleAdvance,adoptedNaturalBulletStableWidth} from "./native-advance.ts";
import {verifyNativeSpaceFace,planReviewedNativeBlank,planExplicitNativeSeparator,planInklessReviewedNativeBlank,planReviewedPositionedBlanks,type VerifiedFace} from "./native-space-planner.ts";
import { plainInlineText, richTextForNode, safeHref } from "../domain/rich-text.ts";
import {hasNativeNamedTemplateStyle,nativeBundledTemplateFace} from "./named-template-style.ts";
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
const fontsXml = (font:string) => {const native=xml(nativeWordFontName(font));return `<w:rFonts w:ascii="${native}" w:hAnsi="${native}" w:eastAsia="${native}" w:cs="${native}"/>`;};
const halfPt = (size:number) => Math.round(size*2);
const markerStyles = {bullet:"•",circle:"◦",square:"▪",dash:"–",decimal:"%1.",none:""} as const;
type Marker = keyof typeof markerStyles;
const markerOf = (value: unknown): Marker => typeof value === "string" && Object.hasOwn(markerStyles,value) ? value as Marker : "bullet";

function planResumeDocx(draft: DocxDraft,historicalAssets?:HistoricalWordAssets,nativeAdvanceFaces?:ReadonlyMap<string,VerifiedFace>) {
  const historicalEmbeddingEnabled=Boolean(historicalAssets);
  const reviewedRegions=applicableNativeAuthoredRegions(draft);
  const openEntries=new Map(reviewedRegions?.groups.flatMap(g=>g.terminalEntry?[[g.terminalEntry.blockId,g.terminalEntry] as const]:[])??[]);
  const warnings = new Set<string>();
  const nativeAdvance=applicableNativeAdvanceWitnesses(draft),advanceRows=new Map(nativeAdvance?.rows.map(row=>[row.blockId,row])??[]),titleRows=new Map(nativeAdvance?.titleRows?.map(row=>[row.blockId,row])??[]),texGlueRows=new Map(nativeAdvance?.texGlue?.rows.map(row=>[row.blockId,row])??[]),texLinkedRows=new Map(nativeAdvance?.texLinkedBullets?.map(row=>[row.blockId,row])??[]),texMarkedRows=new Map(nativeAdvance?.texMarkedGlue?.rows.map(row=>[row.blockId,row])??[]);
  const sentenceRows=new Map(nativeAdvance?.basis==="reviewed-adopted-font"?nativeAdvance.texSentenceGaps?.rows.map(row=>[row.blockId,row])??[]:[]);
  const styledBlankRows=new Map(applicableNativeStyledBlanks(draft)?.rows.map(r=>[r.blockId,r])??[]);
  const design = draft.design;
  const namedStyle=hasNativeNamedTemplateStyle(design)&&!draft.photo;
  const selectedFace=(family:string,weight:number,markedBold=false)=>
    (namedStyle?nativeBundledTemplateFace(family,markedBold?Math.max(700,weight):weight):undefined)??
      {family,bold:markedBold||weight>=600,weight};
  const font = fontName(design.font) || "Arial";
  const families = new Set<string>([font]);
  const historicalFaces:HistoricalWordFace[]=[];
  const recordHistorical=(family:string,weight:number,italic:boolean)=>{
    if(wordHistoricalFamily(family))historicalFaces.push({alias:family,style:italic?"italic":"normal",weight:weight>=600?700:400});
  };
  recordHistorical(font,400,false);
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
  let tab=bodyWidth,rightColumnInset=0;
  const textRun=(text:string, properties="")=>`<w:r>${properties ? "<w:rPr>"+properties+"</w:rPr>" : ""}${text.split(/(\r\n?|\n|\t)/).filter(Boolean).map(token=>token==="\t"?"<w:tab/>":/^[\r\n]/.test(token)?"<w:br/>":`<w:t xml:space="preserve">${xml(token)}</w:t>`).join("")}</w:r>`;
  type ResolvedRun = {font:string;size:number;weight:number;color?:string;italic?:boolean;underline?:boolean;strike?:boolean;tracking?:number;emphasisFont?:string;underlineLinks?:boolean;linkColor?:string};
  const nativeSpaceFaces=new Map<string,VerifiedFace|undefined>();
  const separatorRequests=new Map<string,{family:string;weight:400|700;italic:boolean}>();
  type Prepared={run:RichTextRun;nativeSpacing?:number};
  const prepareNativeRuns=(runs:readonly RichTextRun[], appearance:ResolvedRun):Prepared[]=>{
    // Source-reviewed literal blanks may use native signed spacing solely
    // with the independently hash-verified historical face already opted into
    // embedding. Ordinary export never assumes an installed version identity.
    const prepared:Prepared[]=runs.map(run=>({run}));
    const faceCache=nativeSpaceFaces;
    const styleOf=(run:RichTextRun)=>{
      const family=run.bold&&appearance.emphasisFont?appearance.emphasisFont:appearance.font;
      return {family,weight:(run.bold||appearance.weight>=600?700:400) as 400|700,
        italic:Boolean(run.italic||appearance.italic),sizePt:bounded(run.sizePt,6,60)??appearance.size,
        trackingPt:appearance.tracking,underline:Boolean(run.underline||appearance.underline||(run.href&&appearance.underlineLinks!==false)),
        strike:Boolean(run.strike||appearance.strike),href:safeHref(run.href)||undefined};
    };
    // Existing literal separators can be widened as editable native blanks
    // with the exact pinned face. Never move the blank into a link/mark.
    for(let i=1;i+1<prepared.length;i++){
      const a=prepared[i-1],blank=prepared[i],b=prepared[i+1];
      if(blank.run.text!==" "||blank.run.spacePt===undefined||blank.run.href||blank.run.color||blank.run.bold||blank.run.italic||blank.run.underline||blank.run.strike||
         a.run.spacePt!==undefined||b.run.spacePt!==undefined)continue;
      const previous=styleOf(a.run),selected=styleOf(blank.run),next=styleOf(b.run);
      if(blank.run.spacePt<selected.sizePt*.75||blank.run.spacePt>16||
         selected.underline||selected.strike||previous.family!==selected.family||next.family!==selected.family||
         previous.weight!==selected.weight||next.weight!==selected.weight||previous.italic!==selected.italic||next.italic!==selected.italic||
         previous.sizePt!==selected.sizePt||next.sizePt!==selected.sizePt)continue;
      const previousWord=a.run.text.match(/[!-~]+$/u)?.[0],nextWord=b.run.text.match(/^[!-~]+/u)?.[0];
      if(!previousWord||!nextWord)continue;
      const request={family:selected.family,weight:selected.weight,italic:selected.italic};
      // For a historical version, only the exact explicitly opted-in
      // embedding bytes may establish the face. The ordinary export must
      // never assume that a receiving native app has this version installed.
      const historicalFamily=wordHistoricalFamily(selected.family);
      let face:VerifiedFace|undefined;
      if(historicalFamily){
        if(!historicalAssets)continue;
        const key=JSON.stringify([selected.family,selected.weight,selected.italic]);
        if(!faceCache.has(key)){
          const asset=historicalFamily.faces.find(f=>f.weight===selected.weight&&f.style===(selected.italic?"italic":"normal"));
          const bytes=asset&&historicalAssets.get(asset.asset);
          faceCache.set(key,bytes?verifyNativeSpaceFace(request,bytes):undefined);
        }
        face=faceCache.get(key);
      }else{
        const key=separatorFaceKey(request);separatorRequests.set(key,request);
        face=nativeAdvanceFaces?.get(key);
      }
      if(!face)continue;
      const plan=planExplicitNativeSeparator({previousWord,nextWord,spacePt:blank.run.spacePt,previous,blank:selected,next},face);
      if(plan?.kind==="space")blank.nativeSpacing=plan.spacingTwips;
    }
    if(historicalAssets&&runs.some(run=>run.spacePt!==undefined)){
      for(let i=1;i+1<prepared.length;i++){
        const a=prepared[i-1],blank=prepared[i],b=prepared[i+1];
        if(blank.run.text!==" "||blank.run.spacePt===undefined||a.run.spacePt!==undefined||b.run.spacePt!==undefined||
          blank.nativeSpacing!==undefined||a.nativeSpacing!==undefined||b.nativeSpacing!==undefined)continue;
        const sameInkContext=a.run.color===blank.run.color&&blank.run.color===b.run.color&&a.run.href===blank.run.href&&blank.run.href===b.run.href;
        const inkless=blank.run.color===undefined&&!blank.run.underline&&!blank.run.strike&&!blank.run.bold&&!blank.run.italic&&blank.run.sizePt===undefined&&
          [a.run,blank.run,b.run].every(r=>!r.href||safeHref(r.href)===r.href);
        if(!sameInkContext&&!inkless)continue;
        const previousWord=a.run.text.match(/[!-~]+$/u)?.[0],nextWord=b.run.text.match(/^[!-~]+/u)?.[0];
        if(!previousWord||!nextWord)continue;
        const previous=styleOf(a.run),selected=styleOf(blank.run),next=styleOf(b.run);
        const family=wordHistoricalFamily(selected.family);if(!family)continue;
        const key=JSON.stringify([selected.family,selected.weight,selected.italic]);
        let face=faceCache.get(key);
        if(!faceCache.has(key)){
          const asset=family.faces.find(f=>f.weight===selected.weight&&f.style===(selected.italic?"italic":"normal"));
          const bytes=asset&&historicalAssets.get(asset.asset);
          face=bytes&&verifyNativeSpaceFace(selected,bytes);
          faceCache.set(key,face);
        }
        if(!face)continue;
        const input={previousWord,nextWord,spacePt:blank.run.spacePt,previous,blank:selected,next};
        const plan=sameInkContext?planReviewedNativeBlank(input,face):planInklessReviewedNativeBlank(input,face);
        if(!plan)continue;
        if(plan.kind==="space"){
          blank.nativeSpacing=plan.spacingTwips;
        }else{
          // Replace only the final ASCII character and the existing space,
          // after shaping proves the split preserves all original glyphs.
          a.run={...a.run,text:a.run.text.slice(0,-1)};
          blank.run={...a.run,text:plan.pair,spacePt:blank.run.spacePt};
          blank.nativeSpacing=plan.spacingTwips;
        }
      }
    }
    return prepared;
  };
  const styled=(runs:readonly RichTextRun[],appearance:ResolvedRun,prepared=prepareNativeRuns(runs,appearance))=>{
    // Adjacent marked runs with an identical target remain one clickable native hyperlink.
    const groups:{href?:string;runs:string[]}[]=[];
    for(const {run,nativeSpacing} of prepared){
      if(!run.text)continue;
      const link = safeHref(run.href) || undefined;
      if (run.href && !link) warnings.add("An unsupported link target was kept as plain text.");
      if(run.spacePt!==undefined){if(nativeSpacing!==undefined)warnings.add("Word uses verified editable character spacing for selected physical blanks; receiving applications may substitute fonts or reflow.");else warnings.add("Word retains reviewed fixed inline spacing as ordinary editable whitespace; its exact advance depends on the installed font and native layout.");}
      const runSize=bounded(run.sizePt,6,60)??appearance.size;
      if(Math.abs(runSize-halfPt(runSize)/2)>1e-6)warnings.add("Word stores font sizes in half-point increments; sizes are rounded to the nearest valid half-point and may affect wrapping.");
      const runFont=run.bold && appearance.emphasisFont ? appearance.emphasisFont : appearance.font;
      families.add(runFont);
      recordHistorical(runFont,run.bold?700:appearance.weight,Boolean(run.italic||appearance.italic));
      const ink=validColor(run.color)??(link?(appearance.linkColor??appearance.color):appearance.color);
      const face=selectedFace(runFont,appearance.weight,Boolean(run.bold));
      families.add(face.family);
      const string=textRun(run.text,fontsXml(face.family)+
        (face.bold?"<w:b/>":'<w:b w:val="0"/>')+
        (run.italic||appearance.italic?"<w:i/>":'<w:i w:val="0"/>')+
        (run.strike||appearance.strike?"<w:strike/>":"")+
        (ink?`<w:color w:val="${ink}"/>`:"")+
        (nativeSpacing!==undefined?`<w:spacing w:val="${nativeSpacing}"/>`:appearance.tracking!==undefined?`<w:spacing w:val="${Math.round(appearance.tracking*20)}"/>`:"")+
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
  const nativeAnchorBefore=new Map<string,number>();
  const nativeTerminalMarked=new Set<string>();
  const nativeMixedJustified=new Set<string>();
  const mixedEntry=new Map<string,{heading:ResumeNode;pitch:number}>();
  const mixedExit=new Map<string,{mixed:ResumeNode;pitch:number;ratio:number;adoptedDate:boolean}>();
  let reviewedBodyFlow=false;
  let activeAuthoredRightEntry:{proof:NativeAuthoredRightEntry;heading:ResumeNode}|undefined;
  let activeAuthoredRightExit:{body:ResumeNode;heading:ResumeNode;ratio:number;proof:{bodyLines:number;sourcePitchPt:number;roleId:string}}|undefined;
  const adjacentPairs=new Map((applicableNativePdfAdjacent(draft)?.pairs??[]).map(p=>[p.next.id,p]));
  let previousNative:NativeAdjacentGeometry|undefined;
  let pairs=new Map<string,ResumeNode>(),consumed=new Set<string>();
  const beginInlineRegion=(nodes:readonly ResumeNode[],allow=true)=>{
    pairs=allow?inlineHeadingPairsForRegion(nodes):new Map();consumed=new Set();previousNative=undefined;
  };
  const renderNodes=(nodes:readonly ResumeNode[], inherited:Partial<ResumeDesign>, parentType:ResumeNode["type"]|undefined, parentTypography:Typography, inheritedList?:List,parentBorderAttrs?:string,parentBorderRounding?:number,parentNativeLeading?:number):string=>{
    let siblingList:List|undefined;
    return nodes.map((node,nodeIndex)=>{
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
      const color=localColor??(accent?validColor(settings.color):(!design.layout||namedStyle)?(node.type==="contact"?"455B57":"172C29"):undefined);
      const alignment=nativeMixedJustified.has(node.id)?"justify":typography.align||settings.align||"left";
      const jc=alignment==="justify"?"both":["left","center","right"].includes(alignment)?alignment:"left";
      const customTabWidth=bounded(typography.tabWidth,12,240);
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
      let before=nativeAnchorBefore.get(node.id)??explicitBefore??(hasVisibleParagraph?space*(bounded(settings.gap,0,40)??7):0);
      const line=bounded(typography.lineHeight,1,3)??(!design.layout?resumeRowLeading(node.type):undefined);
      let autoLeading=reviewedLeading.get(node.id),reviewedHeadingBorderGap:number|undefined;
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
      const dateAppearance:ResolvedRun=dated?{...appearance,font:dateFont,size:bounded(date?.size,6,60)??size*.89,italic:date?.italic??true,weight:400,color:validColor(date?.color)??localColor??((!design.layout||namedStyle)?"455B57":appearance.color)}:appearance;
      if(dated && date?.font)families.add(dateFont);
      // Match the editor's explicit standard bullet geometry as editable
      // paragraph indentation and a native numbering suffix tab. Preserve
      // numbering identity; unsupported nested/alternate/date rows keep Word's
      // natural list defaults instead of inventing offsets.
      let listIndent=rightColumnInset?`<w:ind w:right="${rightColumnInset}"/>`:"";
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
          listIndent=`<w:ind w:left="${left}" w:hanging="${left-markerLeft}"${rightColumnInset?` w:right="${rightColumnInset}"`:""}/>`;
          listTab=`<w:tabs><w:tab w:val="left" w:pos="${left}"/></w:tabs>`;
        }else warnings.add("Custom list indentation and marker inset use Word defaults for unsupported marker, nesting, detail or geometry.");
      }
      // Native editable paragraph border, not an image or a detached row.
      // Word stores width in eighth points and border distance in whole
      // points. A between border separates adjacent identical bordered
      // paragraphs (Word otherwise groups these into one shared border).
      let dividerXml="",dividerAttrs:string|undefined;
      const visibleDivider=consumed.has(node.id)?undefined:inline?.dividerAfter??node.dividerAfter;
      if(visibleDivider){
        const d=visibleDivider,ink=validColor(d.color),width=bounded(d.widthPt,.25,3),gap=bounded(d.gapPt,0,24);
        if(ink&&width!==undefined&&gap!==undefined&&["paragraph","section","header","subtitle"].includes(node.type)&&
          title.some(r=>r.text.trim())&&!hasDetails&&!node.trailingDetail){
          const sz=Math.round(width*8),space=Math.round(gap);
          const attrs=`w:val="single" w:sz="${sz}" w:space="${space}" w:color="${ink}"`;
          dividerAttrs=attrs;
          dividerXml=`<w:pBdr><w:bottom ${attrs}/><w:between ${attrs}/></w:pBdr>`;
          warnings.add("Word renders source dividers as native paragraph borders; exact border positioning and pagination may differ.");
          if(Math.abs(width-sz/8)>1e-6||Math.abs(gap-space)>1e-6)warnings.add("Word divider widths round to eighth points and border gaps round to whole points.");
        }else warnings.add("Unsupported source divider geometry was omitted from Word.");
      }
      let preparedTitle=prepareNativeRuns(title,appearance),verifiedExplicitBlanks=false;
      const styledBlank=styledBlankRows.get(node.id);
      if(styledBlank&&historicalAssets&&!inline&&!hasDetails&&appearance.font===styledBlank.font&&appearance.size===styledBlank.sizePt&&appearance.weight===400&&!appearance.italic&&!appearance.underline&&!appearance.strike&&appearance.underlineLinks===false&&(appearance.tracking??0)===0){
        const family=wordHistoricalFamily(styledBlank.font),asset=family?.faces.find(f=>f.weight===400&&f.style==="normal"),bytes=asset&&historicalAssets.get(asset.asset),face=bytes&&verifyNativeSpaceFace({family:styledBlank.font,weight:400,italic:false},bytes);
        const lexical=styledBlank.kind==="linked-bullet"&&currentList?.level===0&&currentList.marker==="bullet"?nativeStyledBulletRuns(node,styledBlank):styledBlank.kind===undefined?title:undefined;
        const verified=face&&lexical&&planReviewedPositionedBlanks(lexical,styledBlank,face);
        if(verified){preparedTitle=verified;warnings.add("Reviewed exact PDF lexical positions use native editable existing-blank spacing and shape-equivalent same-ink glyph boundaries; no wrap is forced.");}
      }
      const texGlue=texGlueRows.get(node.id),texGlueFace=nativeAdvanceFaces?.get(node.id);
      if(texGlue){
        let applied=false;
        // Word-only source model is recomputed from the selected exact
        // embedded asset and authored physical width, not stored target
        // line positions. No saved rich text or forced breaks change.
        const shape=texGlueFace&&historicalEmbeddingEnabled&&wordHistoricalFamily(appearance.font)&&
          texGlueFace.identity.sha256===texGlue.assetSha256&&nativeAdvanceVersion(texGlueFace)===texGlue.version&&
          appearance.font===texGlue.font&&appearance.size===texGlue.sizePt&&appearance.weight===400&&!appearance.italic&&!appearance.underline&&!appearance.strike&&
          title.map(r=>r.text).join("")===node.text&&title.every(r=>!r.href&&!r.bold&&!r.italic&&!r.underline&&!r.strike&&!r.color&&r.sizePt===undefined&&r.spacePt===undefined)&&
          modelAdoptedTexFirstpass(node.text,texGlue.sizePt,texGlue.widthPt,texGlueFace);
        if(shape){
          const proposed=prepareNativeRuns(shape.runs,appearance);
          if(proposed.every(r=>r.run.spacePt===undefined||r.nativeSpacing!==undefined)){
            preparedTitle=proposed;applied=true;warnings.add("Reviewed adopted literal TeX first-pass glue uses editable native character spacing from the exact selected font and authored list width. This is not original source font identity; native reflow may differ.");
          }
        }
        if(!applied)warnings.add("Reviewed TeX glue requires the exact historical font embedding and complete safe native blank transport; ordinary editable flow is retained.");
      }
      const openEntry=openEntries.get(node.id);
      if(openEntry?.naturalPrefix&&historicalAssets&&reviewedLeading.has(node.id)&&node.type==="paragraph"&&reviewedBodyFlow&&!inline&&!hasDetails&&
         appearance.underlineLinks===false&&appearance.weight===400&&!appearance.italic&&!appearance.underline&&!appearance.strike&&(appearance.tracking??0)===0){
       const asset=wordHistoricalFamily(appearance.font)?.faces.find(f=>f.weight===400&&f.style==="normal"),bytes=asset&&historicalAssets.get(asset.asset),face=bytes&&verifyNativeSpaceFace({family:appearance.font,weight:400,italic:false},bytes);
       const proposed=face&&planOpenNaturalPrefix(title,openEntry,appearance.size,tab/20,face);
       if(proposed){preparedTitle=proposed;warnings.add("Reviewed open terminal ordinary prefix uses the exact selected static font natural advances and legal one-twip editable compensation. No source line membership or paragraph closure is inferred.");}
      }
      const marked=texMarkedRows.get(node.id),markedFace=nativeAdvanceFaces?.get(node.id);
      if(marked){
       const proposed=markedFace&&historicalEmbeddingEnabled&&wordHistoricalFamily(appearance.font)&&appearance.font===marked.font&&appearance.size===marked.sizePt&&appearance.weight===400&&!appearance.italic&&!appearance.underline&&!appearance.strike&&appearance.underlineLinks===false&&
         title.map(r=>r.text).join("")===node.text?planAdoptedTexMarkedRagged(title,marked,markedFace):undefined;
       if(proposed){preparedTitle=proposed;warnings.add("Reviewed adopted literal TeX ragged marked glue uses the exact selected font and authored width, retaining editable links and underlined text. This does not identify original source font version; native wrapping can differ.");}
       else{
        if(nativeTerminalMarked.has(node.id)){before=explicitBefore??(hasVisibleParagraph?space*(bounded(settings.gap,0,40)??7):0);autoLeading=undefined;nativeAnchorBefore.delete(node.id);nativeTerminalMarked.delete(node.id);}
        warnings.add("Reviewed marked TeX glue requires complete exact static font transport; ordinary editable flow retained.");
       }
      }
      const linkedTex=texLinkedRows.get(node.id),linkedFace=nativeAdvanceFaces?.get(node.id);
      if(linkedTex){
       const proposed=linkedFace&&historicalEmbeddingEnabled&&node.type==="bullet"&&currentList?.level===0&&currentList.marker==="bullet"&&
        wordHistoricalFamily(appearance.font)&&appearance.font===linkedTex.font&&appearance.size===linkedTex.sizePt&&appearance.weight===400&&
        !appearance.italic&&!appearance.underline&&!appearance.strike&&appearance.underlineLinks===false&&title.map(r=>r.text).join("")===node.text?
         planAdoptedTexLinkedBullet(node,linkedTex,linkedFace):undefined;
       if(proposed){preparedTitle=proposed;warnings.add("Reviewed adopted literal one-line TeX link item uses selected static font natural blank advances with editable source text and links; native applications may reflow.");}
       else warnings.add("Reviewed literal TeX link item did not satisfy safe native font transport.");
      }
      const lexicalTitle=titleRows.get(node.id),titleFace=nativeAdvanceFaces?.get(node.id);
      if(lexicalTitle){
       const proposed=titleFace&&reviewedBodyFlow&&!inline&&historicalEmbeddingEnabled&&(nativeAdvance?.basis!=="reviewed-adopted-font"||nativeAdoptedBoldTitleFits(node,design,tab/20))&&wordHistoricalFamily(appearance.font)&&appearance.font===lexicalTitle.font&&appearance.size===lexicalTitle.sizePt&&appearance.weight===700&&!appearance.italic&&!appearance.underline&&!appearance.strike&&
        title.map(r=>r.text).join("")===node.text&&title.every(r=>!r.href&&(nativeAdvance?.basis==="reviewed-adopted-font"?r.bold===true:!r.bold)&&!r.italic&&!r.underline&&!r.strike&&!r.color&&r.sizePt===undefined&&r.spacePt===undefined)?
        planNativeSourceTitleAdvance(node.text,lexicalTitle,titleFace,tab/20,nativeAdvance?.basis==="reviewed-adopted-font"):undefined;
       if(proposed){preparedTitle=proposed.map(p=>({run:{text:p.text,...(nativeAdvance?.basis==="reviewed-adopted-font"?{bold:true}:{})},nativeSpacing:p.nativeSpacing}));warnings.add(nativeAdvance?.basis==="reviewed-adopted-font"?"Reviewed authored bold title adopts exact selected static font natural advances; this does not identify original source font version. Separate right cells and line rules remain unchanged.":"Reviewed exact source bold title natural advances use bounded native editable spacing; separate right cells, line rules and source font size remain unchanged.");}
       else warnings.add("Reviewed source title spacing was not safe for this Word projection; ordinary editable spacing retained.");
      }
      const advance=advanceRows.get(node.id),advanceFace=nativeAdvanceFaces?.get(node.id);
      if(advance){
        const plain=(node.type==="paragraph"||node.type==="bullet"&&currentList?.marker==="bullet"&&currentList.level===0)&&title.length&&title.every(run=>!run.href&&!run.bold&&!run.italic&&!run.underline&&!run.strike&&!run.color&&run.sizePt===undefined&&(run.spacePt===undefined||run.text===" "))&&
          title.map(run=>run.text).join("")===node.text&&!appearance.underline&&!appearance.strike&&(appearance.tracking??0)===0&&appearance.font===advance.font&&appearance.weight===advance.weight&&Boolean(appearance.italic)===advance.italic&&appearance.size===advance.sizePt;
        const explicit=nativeExplicitAdvanceBlanks(node,advance);
        const ordinary=plain&&explicit&&advanceFace&&(!wordHistoricalFamily(advance.font)||historicalEmbeddingEnabled)?planNativeAdvanceFragments(node.text,advance,advanceFace,explicit):undefined;
        const sentence=sentenceRows.get(node.id);
        const sourceSentence=ordinary&&sentence&&plain&&explicit?.size===0&&advanceFace&&historicalEmbeddingEnabled&&reviewedBodyFlow&&node.type==="paragraph"&&!inline&&!hasDetails&&
          wordHistoricalFamily(advance.font)&&sentence.blockSha256===advance.blockSha256&&sentence.font===advance.font&&sentence.sizePt===advance.sizePt&&
          sentence.assetSha256===advance.assetSha256&&sentence.version===advance.version?planAdoptedTexSentenceGaps(title,sentence,advanceFace):undefined;
        const sentencePlan=sourceSentence&&sentence&&advanceFace?planNativeTexSentenceAdvance(node.text,advance,advanceFace,sentence.widthPt,tab/20,sourceSentence.offsets):undefined;
        if(sentencePlan)warnings.add("Reviewed authored literal TeX sentence blanks use bounded editable native spacing with unchanged natural line membership; receiving applications may reflow.");
        const proposed=sentencePlan??ordinary;
        const exactAdoptedWidth=advance.adoptedListWidthPt===undefined||advanceFace&&node.type==="bullet"&&proposed&&(
          adoptedNaturalBulletCrossesWidth(node.text,advance.sizePt,advance.adoptedListWidthPt,advanceFace)||
          adoptedNaturalBulletStableWidth(node.text,advance.sizePt,advance.adoptedListWidthPt,advanceFace,proposed.fragments));
        const corrected=exactAdoptedWidth?proposed:undefined;
        if(corrected){verifiedExplicitBlanks=(explicit?.size??0)>0;preparedTitle=corrected.parts.map(part=>({run:{text:part.text},nativeSpacing:part.spacingTwips}));warnings.add(nativeAdvance?.basis==="reviewed-adopted-font"?"Reviewed adopted font natural advances use bounded editable one-twip character spacing for Word’s half-point rounding; this does not identify the original source font version. Receiving Word applications may substitute fonts or reflow.":"Reviewed native source lexical advances use bounded editable one-twip character spacing where the exact pinned face and source quantization support it. Receiving Word applications may substitute fonts or reflow.");}
        else warnings.add("Reviewed native source lexical advances were not safe or available for this Word projection; ordinary editable spacing is retained.");
      }
      const allBlanksVerified=preparedTitle.every(run=>run.run.spacePt===undefined||run.nativeSpacing!==undefined);
      // Formatting the native paragraph mark prevents the receiving Word
      // engine from silently using the 11pt document default for empty
      // marks and list labels. No exact line height is forced; native
      // larger glyph boxes and edited contents can still reflow.
      if(autoLeading===undefined&&reviewedBodyFlow&&["paragraph","bullet"].includes(node.type)&&
        !node.children?.length&&!inline&&!hasDetails&&!visibleDivider&&!node.typography?.tabWidth&&
        (weight===400||weight===700)&&!appearance.underline&&!appearance.strike&&(!wordHistoricalFamily(roleFont)||historicalEmbeddingEnabled)&&
        bounded(node.typography?.lineHeight,1.1,1.5)!==undefined&&
        (node.type!=="bullet"||currentList?.level===0&&currentList.marker==="bullet"&&markerOf(ls?.marker)==="bullet")&&
        title.length&&allBlanksVerified&&title.every(run=>(!run.underline||historicalEmbeddingEnabled&&!!wordHistoricalFamily(roleFont))&&!run.strike&&
          (run.sizePt===undefined||run.sizePt===size)&&(!run.bold||weight===700)&&
          (!run.italic||Boolean(appearance.italic))&&(!run.bold||!appearance.emphasisFont||appearance.emphasisFont===roleFont)&&
          (!run.href||appearance.underlineLinks===false))){
        autoLeading=pitchLeading.get(node.id)??nativeBodyRelativeLeading({
          text:title.map(run=>run.text).join("")+(node.type==="bullet"?" •":""),
          family:roleFont,sizePt:size,weight,italic:Boolean(appearance.italic),trackingPt:appearance.tracking,
          // Apply the verified underline envelope to the entire homogeneous
          // row conservatively. Inline underline does not alter face/size or
          // natural wrapping; unknown/static-missing faces retain normal flow.
          underline:title.some(r=>r.underline),
        },node.typography!.lineHeight!);
        if(autoLeading!==undefined)warnings.add("Explicit reviewed body line pitch uses editable native proportional spacing where the verified static face and current glyph heights support it; substituted fonts or later edits may change line spacing.");
      }
      const entry=mixedEntry.get(node.id);
      if(entry&&autoLeading!==undefined&&reviewedBodyFlow&&!nativeAnchorBefore.has(node.id)&&!visibleDivider&&!inline&&!hasDetails){
        const corrected=nativeMixedEntryBefore(entry.heading,node,entry.pitch,design,tab/20,autoLeading);
        if(corrected!==undefined){before=corrected;warnings.add("Reviewed source heading to body baseline uses positive editable Word spacing from exact static face metrics.");}
      }
      // Keep the verified homogeneous body pitch when its explicit
      // source inline semantic heading has a safe final mixed glyph box.
      // The paragraph remains native editable with auto (not exact) leading;
      // the larger terminal glyphs may still naturally expand their line.
      if(autoLeading===undefined&&reviewedBodyFlow&&node.type==="paragraph"&&inline&&!consumed.has(node.id)&&!node.children?.length&&!hasDetails&&
        weight===400&&headingWeight===700&&!appearance.italic&&!appearance.underline&&!appearance.strike&&
        !headingAppearance.italic&&!headingAppearance.underline&&!headingAppearance.strike&&!node.typography?.tabWidth&&!hType.tabWidth&&
        (!wordHistoricalFamily(roleFont)||historicalEmbeddingEnabled)&&(!wordHistoricalFamily(headingFont)||historicalEmbeddingEnabled)&&
        (!visibleDivider||!!dividerXml)&&bounded(node.typography?.lineHeight,1.1,1.5)!==undefined&&
        node.typography?.align==="justify"&&alignment==="justify"&&node.typography?.font===roleFont&&node.typography?.size===size&&
        hType.font===headingFont&&hType.size===headingSize&&(appearance.tracking??0)===0&&(headingAppearance.tracking??0)===0&&
        title.length&&inlineRuns.length&&title.map(r=>r.text).join("")===node.text&&inlineRuns.map(r=>r.text).join("")===inline.text&&
        title.every(r=>!r.href&&!r.underline&&!r.strike&&!r.bold&&!r.italic&&r.spacePt===undefined&&(r.sizePt===undefined||r.sizePt===size))&&
        inlineRuns.every(r=>!r.href&&!r.underline&&!r.strike&&!r.italic&&r.spacePt===undefined&&(r.sizePt===undefined||r.sizePt===headingSize)&&(!r.bold||!headingAppearance.emphasisFont||headingAppearance.emphasisFont===headingFont))){
        autoLeading=nativeInlineHeadingRelativeLeading({text:node.text,family:roleFont,sizePt:size,weight:400,italic:false,trackingPt:0},
          {text:inline.text,family:headingFont,sizePt:headingSize,weight:700,italic:false,trackingPt:0},node.typography!.lineHeight!,tab/20);
        if(autoLeading!==undefined){
          warnings.add("Reviewed inline heading paragraphs use safely bounded native proportional body leading; mixed terminal glyphs and edits may naturally reflow.");
          // Both authored borders are already distinct native paragraph
          // borders (including quantized width/gap/color). A between border
          // on this mixed child additionally creates top spacing in native
          // Word/Writer, even though its divider belongs to the terminal
          // inline heading. Preserve the parent border AND terminal bottom
          // border. Keep traditional between semantics for adjacent equal
          // border groups and all unsupported/unreviewed contexts.
          if(parentType==="section"&&parentBorderAttrs&&dividerAttrs&&parentBorderAttrs!==dividerAttrs&&
            nodes.slice(0,nodeIndex).every(n=>n.hidden)&&inline.dividerAfter&&!node.dividerAfter){
            dividerXml=`<w:pBdr><w:bottom ${dividerAttrs}/></w:pBdr>`;
            warnings.add("Distinct reviewed parent and inline terminal dividers use native bottom borders without an extra between border on the mixed body; receiving layout or edits may reflow.");
          }
        }
      }
      // Reviewed heading line boxes should not accumulate native font
      // minimum-leading expansion between source sections. This is the
      // same native proportional translation as reviewed body pitch, not
      // a target-page adjustment. Preserve ordinary paragraph before/after,
      // editability, and any independently supported border. Mixed, linked,
      // potentially wrapping or unavailable face headings keep natural flow.
      if(autoLeading===undefined&&reviewedBodyFlow&&node.type==="section"&&!consumed.has(node.id)&&!inline&&!hasDetails&&
        node.typography?.font===roleFont&&node.typography?.size===size&&node.typography?.weight===700&&node.typography.letterSpacing===0&&
        !appearance.italic&&!appearance.underline&&!appearance.strike&&!node.typography.tabWidth&&
        (!wordHistoricalFamily(roleFont)||historicalEmbeddingEnabled)&&(!visibleDivider||!!dividerXml)&&
        line!==undefined&&alignment==="left"&&title.length&&title.map(run=>run.text).join("")===node.text&&
        title.every(run=>!run.href&&!run.underline&&!run.strike&&!run.italic&&run.spacePt===undefined&&
          (run.sizePt===undefined||run.sizePt===size)&&(!run.bold||!appearance.emphasisFont||appearance.emphasisFont===roleFont))){
        autoLeading=nativeHeadingRelativeLeading({text:node.text,family:roleFont,sizePt:size,weight:700,italic:false,trackingPt:0},line,tab/20);
        if(autoLeading!==undefined){
          warnings.add("Reviewed single-face heading line boxes use native proportional leading to preserve physical section spacing; substituted fonts or edits may naturally reflow.");
          if(dividerAttrs&&node.dividerAfter===visibleDivider)reviewedHeadingBorderGap=node.dividerAfter?.gapPt;
        }
      }
      // Only the exact first visible child of a verified authored heading
      // has this adjacent border interval. Redistribute solely the native
      // whole-point border rounding into the explicitly reviewed positive
      // before spacing; native source anchors, new pages or competing
      // dividers must retain their own rules.
      if(reviewedBodyFlow&&parentType==="section"&&parentBorderAttrs&&parentBorderRounding!==undefined&&
        nodes.slice(0,nodeIndex).every(n=>n.hidden)&&!node.pageBreakBefore&&!nativeAnchorBefore.has(node.id)&&
        ["paragraph","role"].includes(node.type)&&!inline&&!visibleDivider&&!trailing.length&&
        node.typography?.font===roleFont&&node.typography.size===size&&(weight===400||weight===700)&&
        bounded(node.typography.spaceBefore,.25,80)!==undefined&&before===node.typography.spaceBefore&&
        (!wordHistoricalFamily(roleFont)||historicalEmbeddingEnabled)&&
        title.length&&title.every(r=>(r.sizePt===undefined||r.sizePt===size)&&(!r.bold||weight===700)&&(!r.italic||Boolean(appearance.italic))&&
          (!r.bold||!appearance.emphasisFont||appearance.emphasisFont===roleFont))&&
        nativeVerifiedStaticRow({text:title.map(r=>r.text).join(""),family:roleFont,sizePt:size,weight,italic:Boolean(appearance.italic),trackingPt:appearance.tracking})&&
        (!dated||(!wordHistoricalFamily(dateFont)||historicalEmbeddingEnabled)&&
          nativeVerifiedStaticRow({text:details.map(r=>r.text).join(""),family:dateFont,sizePt:dateAppearance.size,weight:400,italic:Boolean(dateAppearance.italic),trackingPt:dateAppearance.tracking}))){
        const compensated=nativeBorderAdjacentBefore(parentBorderRounding,before);
        if(compensated!==undefined){
          before=compensated;
          warnings.add("Reviewed adjacent heading border and explicit paragraph spacing preserve their combined physical interval across native Word unit rounding; edits may naturally reflow.");
        }
      }
      // For an independently proved literal authored right-region entry,
      // the terminal inline divider belongs to the final line, not this
      // first body baseline. Use only the actually emitted heading/body
      // auto ratios and the parent's rounded bottom border, preserving all
      // line rules, mixed terminal typography and positive editability.
      const entryProof=activeAuthoredRightEntry;
      if(entryProof&&historicalEmbeddingEnabled&&reviewedBodyFlow&&node.id===entryProof.proof.bodyId&&inline?.id===entryProof.proof.inlineId&&
        parentType==="section"&&nodes.slice(0,nodeIndex).every(n=>n.hidden)&&parentBorderAttrs&&parentNativeLeading!==undefined&&autoLeading!==undefined&&
        !nativeAnchorBefore.has(node.id)&&!!dividerXml&&!dividerXml.includes("<w:between")&&before===node.typography?.spaceBefore){
        const previous=nativeAdjacentGeometry(entryProof.heading,design,parentNativeLeading,undefined,true,tab/20);
        const current=nativeAdjacentGeometry(node,design,autoLeading,undefined,false,tab/20);
        const corrected=previous&&current?nativePdfAdjacentBefore(previous,current,entryProof.proof.sourcePitchPt,before):undefined;
        if(corrected!==undefined){before=corrected;warnings.add("Reviewed literal right-column section entry uses bounded positive native paragraph spacing with its preserved terminal inline heading; receiving applications may reflow.");
          if(entryProof.proof.exit)activeAuthoredRightExit={body:node,heading:inline,ratio:autoLeading,proof:{bodyLines:entryProof.proof.bodyLines,...entryProof.proof.exit}};}

      }
      // Translate only the independently reviewed complete adjacent source
      // interval using the actual emitted native line rule and positive gap.
      // Do not alter explicit native line ratios, text, links, or the border.
      const nativeCurrent=adjacentPairs.size&&historicalEmbeddingEnabled&&reviewedBodyFlow&&!inline&&!node.pageBreakBefore&&
        (node.type!=="bullet"||currentList?.level===0&&currentList.marker==="bullet"&&markerOf(ls?.marker)==="bullet")?nativeAdjacentGeometry(node,design,autoLeading,line===undefined?undefined:Math.round(size*line*20)/20,!!dividerXml,tab/20,verifiedExplicitBlanks):undefined;
      const adjacent=adjacentPairs.get(node.id);
      if(adjacent&&previousNative&&nativeCurrent&&previousNative.id===adjacent.previous.id&&!nativeAnchorBefore.has(node.id)){
        const value=nativePdfAdjacentBefore(previousNative,nativeCurrent,adjacent.next.firstBaselinePt-adjacent.previous.lastBaselinePt,before);
        if(value!==undefined){before=value;warnings.add("Reviewed adjacent complete PDF source rows use bounded positive native paragraph-gap rounding; receiving applications may reflow.");}
      }
      const exit=mixedExit.get(node.id);
      if(exit&&reviewedBodyFlow&&!nativeAnchorBefore.has(node.id)&&!adjacent&&!inline&&!visibleDivider&&!trailing.length&&!node.pageBreakBefore){
        const corrected=nativeMixedExitBefore(exit.mixed,node,exit.pitch,design,exit.ratio,autoLeading,line===undefined?undefined:Math.round(size*line*20)/20,tab/20,before);
        if(corrected!==undefined){before=corrected;warnings.add(exit.adoptedDate?"Reviewed source role baseline uses the explicitly adopted date face’s native ink envelope and editable positive spacing; this does not identify the original date font version.":"Reviewed mixed source paragraph to dated role baseline uses exact native pinned line geometry and editable positive spacing.");}
      }
      const rightExit=activeAuthoredRightExit;
      if(rightExit&&rightExit.proof.roleId===node.id){
        activeAuthoredRightExit=undefined;
        if(historicalEmbeddingEnabled&&reviewedBodyFlow&&!nativeAnchorBefore.has(node.id)&&!adjacent&&!exit&&!inline&&!visibleDivider&&!trailing.length&&!node.pageBreakBefore){
          const value=nativeAuthoredRightExitBefore(rightExit.body,rightExit.heading,node,rightExit.proof,design,rightExit.ratio,autoLeading,line===undefined?undefined:Math.round(size*line*20)/20,tab/20,before);
          if(value!==undefined){before=value;warnings.add("Reviewed literal right-column mixed heading preserves the cumulative authored native role interval using positive editable paragraph spacing; native lines may reflow.");}
        }
      }
      if(title.some(r=>r.text.trim())||hasDetails)previousNative=nativeCurrent;
      const markerInk=node.type==="bullet"?(validColor(ls?.color)??((!design.layout||namedStyle)?validColor(design.color):undefined)):undefined;
      const baseInk=markerInk??color;
      const markFace=selectedFace(roleFont,weight);
      const markPr=fontsXml(markFace.family)+
        (markFace.bold?"<w:b/>":'<w:b w:val="0"/>')+
        (typography.italic?"<w:i/>":'<w:i w:val="0"/>')+
        (baseInk?`<w:color w:val="${baseInk}"/>`:"")+
        `<w:sz w:val="${halfPt(size)}"/><w:szCs w:val="${halfPt(size)}"/>`;
      const tabStops=[
        ...(customTabWidth!==undefined?[`<w:tab w:val="left" w:pos="${Math.round(customTabWidth*20)}"/>`]:[]),
        ...(hasDetails?[`<w:tab w:val="right" w:pos="${tab}"/>`]:[]),
      ];
      const tabsXml=tabStops.length?`<w:tabs>${tabStops.join("")}</w:tabs>`:listTab;
      const props=`<w:pStyle w:val="${style}"/>`+
        (node.pageBreakBefore?"<w:pageBreakBefore/>":"")+
        (node.type==="bullet" && currentList ? `<w:numPr><w:ilvl w:val="${currentList.level}"/><w:numId w:val="${currentList.id}"/></w:numPr>`:"")+
        dividerXml+
        tabsXml+
        `<w:spacing w:before="${Math.round(before*20)}" w:after="0"${autoLeading!==undefined?` w:line="${autoLeading}" w:lineRule="auto"`:line!==undefined?` w:line="${Math.round(Math.max(size*line,inline?headingSize*(bounded(hType.lineHeight,1,3)??resumeRowLeading("section")):0)*20)}" w:lineRule="atLeast"`:""}/>${listIndent}<w:jc w:val="${jc}"/>`;
      const visible=title.some(r=>r.text.trim())||hasDetails;
      if(visible){hasVisibleParagraph=true;recordHistorical(roleFont,weight,Boolean(typography.italic));}
      if(visible && node.type==="bullet" && currentList){
        usedListIds.add(currentList.id);
        if(currentList.markerAppearance===undefined)currentList.markerAppearance=markPr;
        else if(currentList.markerAppearance!==markPr){
          currentList.markerAppearance=null;
          warnings.add("Mixed list marker typography uses native paragraph mark formatting; the receiving Word application may substitute marker styling.");
        }
      }
      const p=visible ? `<w:p><w:pPr>${props}<w:rPr>${markPr}</w:rPr></w:pPr>${styled(title,appearance,preparedTitle)}${inlineText}${hasDetails?"<w:r><w:tab/></w:r>"+styled(details,dateAppearance)+(dated&&trailing.length?styled([{text:" · "}],appearance):"")+styled(trailing,detailAppearance):""}</w:p>`:"";
      const sharesStyle=node.type==="section"||node.type==="header";
      return p+renderNodes(node.children??[],sharesStyle?settings:inherited,node.type,sharesStyle?typography:parentTypography,currentList,visible?dividerAttrs:undefined,visible?reviewedHeadingBorderGap:undefined,visible?autoLeading:undefined);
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
  const pitchLeading=new Map<string,number>(),pitchWitness=applicableNativePitchWitness(draft);
  if(pitchWitness&&historicalEmbeddingEnabled){
    const rowsById=new Map<string,ResumeNode>();
    const visit=(ns:readonly ResumeNode[])=>{for(const n of ns){rowsById.set(n.id,n);visit(n.children??[]);}};visit(draft.children);
    for(const group of pitchWitness.groups){
      const samples=group.rows.map(r=>{
        const n=rowsById.get(r.blockId),t=n?.typography;
        if(!n||!t?.font||!wordHistoricalFamily(t.font)||!t.size||!t.lineHeight||(t.weight!==400&&t.weight!==700))return;
        // A cumulative group depending on independent PDF lexical advances
        // must retain every selected exact native lexical plan, or the
        // whole group falls back. No assumed wrap on missing font assets.
        if(r.sourceLexicalSha256){const advance=advanceRows.get(n.id),face=nativeAdvanceFaces?.get(n.id),runs=richTextForNode(n),explicit=advance&&nativeExplicitAdvanceBlanks(n,advance);
          if(!advance||!face||!explicit||nativeAdvance?.basis!==undefined||nativeAdvance?.texGlue||!runs.length||runs.map(x=>x.text).join("")!==n.text||
            runs.some(x=>x.href||x.bold||x.italic||x.underline||x.strike||x.color||x.sizePt!==undefined||x.spacePt!==undefined&&x.text!==" ")||
            t.underline||t.strike||(t.letterSpacing??0)!==0||t.font!==advance.font||t.weight!==advance.weight||!!t.italic!==advance.italic||t.size!==advance.sizePt||
            !planNativeAdvanceFragments(n.text,advance,face,explicit))return;
        }
        return {row:{text:n.text+(n.type==="bullet"?" •":""),family:t.font,sizePt:t.size,weight:t.weight as 400|700,italic:Boolean(t.italic),trackingPt:t.letterSpacing},
          lineHeight:t.lineHeight,sourcePitchPt:r.sourcePitchPt,sourceLines:r.sourceLines};
      });
      if(samples.some(s=>!s))continue;
      // Both continuous and legal-unit quantized projections are useful
      // only where independently reviewed complete adjacent source rows
      // also bound the physical interval and the native gap can be recomputed.
      const robust=group.region==="main"&&group.segment>0&&group.rows.slice(1).every((r,i)=>{const p=adjacentPairs.get(r.blockId);return p?.segment===group.segment&&p.previous.id===group.rows[i].blockId;});
      const exactSamples=samples as NonNullable<(typeof samples)[number]>[];
      const ratios=(robust?nativeCumulativePitchLeading(exactSamples,true):undefined)??nativeCumulativePitchLeading(exactSamples);
      if(!ratios)continue;
      group.rows.forEach((r,i)=>pitchLeading.set(r.blockId,ratios[i]));
    }
    if(pitchLeading.size)warnings.add("Reviewed independently observed PDF lines use bounded editable native proportional pitch quantization; different receiving fonts or later edits may naturally reflow.");
  }
  const mixedLeading=new Map<string,number>(),mixedProof=applicableNativeMixedBaselines(draft);
  if(mixedProof&&historicalEmbeddingEnabled){
    const nodes=new Map<string,ResumeNode>();const collect=(ns:readonly ResumeNode[])=>ns.forEach(n=>{nodes.set(n.id,n);collect(n.children??[]);});collect(draft.children);
    for(const proof of mixedProof.rows){
      const previous=nodes.get(proof.previousId),current=nodes.get(proof.blockId),next=nodes.get(proof.nextId);
      const value=previous&&current&&next?nativeMixedAdjacentLeading(previous,current,next,proof,design):undefined;
      if(value!==undefined){
        mixedLeading.set(proof.blockId,value);
        if(proof.exit&&current)mixedExit.set(proof.nextId,{mixed:current,pitch:proof.sourceNextPitchPt,ratio:value,adoptedDate:proof.exitDateBasis==="explicit-adopted-date"});
        if(proof.entry){const heading=nodes.get(proof.entry.headingId);if(heading)mixedEntry.set(proof.previousId,{heading,pitch:proof.entry.sourcePitchPt});}

        if(proof.previousJustified&&previous){
          nativeMixedJustified.add(previous.id);
          warnings.add("Reviewed repeated full-width source rows use native editable justification; their last line and adjacent mixed spacing retain native flow.");
        }
        warnings.add("Reviewed historical mixed source paragraph uses editable proportional pitch with verified adjacent source ink separation. Receiving layout or later edits may differ.");
      }
      else warnings.add("Reviewed native mixed paragraph spacing was not safe for this Word projection; ordinary editable leading is retained.");
    }
  }else if(mixedProof)warnings.add("Reviewed native mixed paragraph spacing requires explicitly embedded exact historical faces; ordinary editable leading is retained.");
  // Section marks live in the last real paragraph, not an extra blank
  // text box or a forced-height table. No manual page fitting: Word can
  // reflow each natural column before advancing to the next reviewed page.
  const sections:{body:string;props:string}[]=[];
  const visibleText=(nodes:readonly ResumeNode[]):boolean=>nodes.some(n=>!n.hidden&&
    (richTextForNode(n).some(r=>r.text.trim())||!!n.dates?.trim()||!!n.trailingDetail?.text.trim()||visibleText(n.children??[])));
  const complete=segments?.every(segment=>segment.mode==="single"?visibleText(segment.main):
    visibleText(segment.left)&&visibleText(segment.right)&&(!segment.lead.length||visibleText(segment.lead)));
  const renderRange=(nodes:readonly ResumeNode[],available:number,hasPrior:boolean,suppressBreak:boolean,allowInline=true,leading:ReadonlyMap<string,number>=new Map(),inset=0,rightEntry?:{proof:NativeAuthoredRightEntry;heading:ResumeNode})=>{
    tab=available;rightColumnInset=inset;hasVisibleParagraph=hasPrior;reviewedLeading=new Map([...mixedLeading,...leading]);reviewedBodyFlow=true;activeAuthoredRightEntry=rightEntry;activeAuthoredRightExit=undefined;
    beginInlineRegion(nodes,allowInline);
    return renderNodes(nodes.map((n,i)=>i===0&&suppressBreak&&n.pageBreakBefore?{...n,pageBreakBefore:false}:n),design,undefined,{});
  };
  const nativeAnchorLeading=new Map<string,number>();
  const anchor=applicableNativeDisplayBaselines(draft);
  if(anchor){
      const [first,next]=draft.children,a=nativeDisplayRow(first,design),b=nativeDisplayRow(next,design);
      const firstBefore=bounded(first.typography?.spaceBefore,0,80)??0;
      const nextBefore=bounded(next.typography?.spaceBefore,0,80)??
        (resumeRowMetrics[next.type]??resumeRowMetrics.paragraph)[1]*(bounded(next.style?.gap??design.gap,0,40)??7);
      const nativeInset=design.flowPlan?.[0]?.topInsetMm??design.marginTop??design.margin??12;
      const projected=a&&b&&firstBefore===0&&Math.abs(anchor.baseTopInsetMm-nativeInset)<.001&&
        (historicalEmbeddingEnabled||!wordHistoricalFamily(a.family)&&!wordHistoricalFamily(b.family))?
        reviewedNativeDisplayLeading(anchor,a,b,bodyWidth/20,nextBefore):undefined;
      if(projected){
        nativeAnchorLeading.set(first.id,projected.first);nativeAnchorLeading.set(next.id,projected.next);
        if(anchor.authoredFlow){
          const rows=a&&b?reviewedNativeAuthoredFlow(anchor.authoredFlow,draft.children,design,a,b,projected,bodyWidth/20,historicalEmbeddingEnabled):undefined;
          if(rows){for(const [id,row] of rows){nativeAnchorLeading.set(id,row.line);nativeAnchorBefore.set(id,row.beforePt);}
            warnings.add("The complete reviewed literal authored flow uses native proportional line pitch and bounded positive paragraph gaps from adopted static font metrics; receiving applications may substitute fonts or reflow.");}
          else warnings.add("The complete authored native flow did not satisfy current glyph or source-gap safeguards; ordinary editable flow is retained.");
        }
        if(anchor.third&&b&&draft.children[2]&&draft.children[3]){
          const result=reviewedNativeThirdLeading({...anchor,third:anchor.third},b,draft.children[2],draft.children[3],design,projected.next,bodyWidth/20);
          if(result){nativeAnchorLeading.set(anchor.third.blockId,result.line);nativeAnchorBefore.set(anchor.third.blockId,result.beforePt);
            warnings.add("The verified third source display baseline uses editable native proportional pitch and a bounded ordinary paragraph gap. Receiving Word applications may reflow.");}
          else warnings.add("The reviewed third source display baseline could not be reproduced safely in Word; ordinary editable spacing is retained.");
        }
        warnings.add("The independently reviewed native display baseline witness preserves source display baselines with editable proportional spacing. Receiving apps may substitute fonts or reflow after edits.");
      }else warnings.add("Reviewed native display baseline witness was not safe in this Word projection; ordinary editable leading is retained.");
    }
  if(segments&&complete){
    for(const [segmentIndex,segment] of segments.entries()){
      const gutter=segment.mode==="columns"?Math.round(segment.gutterPt*20):0;
      const endInset=segment.mode==="columns"?Math.round((segment.rightEndInsetPt??0)*20):0;
      const leftWidth=segment.mode==="columns"?Math.round((bodyWidth-gutter-endInset)*segment.leftFraction):bodyWidth;
      const rightWidth=bodyWidth-gutter-endInset-leftWidth;
      const panel=segment.mode==="columns"?segment.leftPanel:undefined;
      const padding=panel?.paddingPt.map(n=>Math.round(n*20));
      const leftInner=leftWidth-(padding?padding[1]+padding[3]:0);
      // Right-first geometry would need bidirectional column flow, which
      // changes more than layout in Word. Keep the exact canonical reading
      // order and reviewed page boundary in a native one-column section.
      if(segment.mode==="single"||segment.readingOrder!=="left-first"||leftWidth<720||rightWidth<720||(panel&&leftInner<480)){
        if(segment.mode==="columns")warnings.add("This reviewed column geometry or reading direction uses a single editable Word column in source reading order.");
        const headingLeading=new Map(nativeAnchorLeading);
        const group=reviewedRegions?.groups.find(g=>g.segment===segmentIndex&&!g.region);
        if(group&&segment.mode==="single"){
          const terminal=group.terminalMarked,marked=terminal&&texMarkedRows.get(terminal.row.blockId),face=marked&&nativeAdvanceFaces?.get(marked.blockId);
          const find=(ns:readonly ResumeNode[],id:string):ResumeNode|undefined=>{for(const n of ns){if(n.id===id)return n;const c=find(n.children??[],id);if(c)return c;}};
          const node=marked&&find(segment.main,marked.blockId);
          const terminalPlan=marked&&face&&node&&historicalEmbeddingEnabled&&planAdoptedTexMarkedRagged(richTextForNode(node),marked,face);
          const extended=terminal&&terminalPlan?reviewedNativeAuthoredRegion({...group,rows:[...group.rows,terminal.row]},segment.main,design,bodyWidth/20,historicalEmbeddingEnabled):undefined;
          if(extended&&terminal){nativeTerminalMarked.add(terminal.row.blockId);warnings.add("Reviewed terminal literal TeX source pitch uses the adopted two-line marked model; the editor independently measured "+terminal.previewLineCount+" lines. Native applications may reflow.");}
          const translated=extended??reviewedNativeAuthoredRegion(group,segment.main,design,bodyWidth/20,historicalEmbeddingEnabled);
          if(translated){for(const [id,row] of translated){headingLeading.set(id,row.line);nativeAnchorBefore.set(id,row.beforePt);}warnings.add("Reviewed literal source region intervals use bounded positive native paragraph gaps and proportional leading; receiving applications may reflow.");}
          else warnings.add("Reviewed literal source region failed native glyph and interval safety checks; ordinary editable spacing is retained.");
        }
        sections.push({body:renderRange(segment.reading,bodyWidth,false,segment.newPage,segment.mode==="single",segment.mode==="single"?headingLeading:new Map()),props:sectionProps("nextPage",undefined,segment.mode==="single"?segment.topInsetMm:undefined)});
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
          const projected=a&&b&&firstBefore===0&&Math.abs(token.baseTopInsetMm-nativeInset)<.001&&
            (historicalEmbeddingEnabled||!wordHistoricalFamily(a.family)&&!wordHistoricalFamily(b.family))?
            reviewedNativeDisplayLeading(token,a,b,bodyWidth/20,nextBefore):undefined;
          if(projected){
            leading.set(firstNode.id,projected.first);leading.set(nextNode.id,projected.next);
            warnings.add("The reviewed single-line display pair uses native proportional line spacing to preserve source baselines. Installed font substitution or future edits in Word can change wrapping; adjust paragraph line spacing if needed.");
          }else warnings.add("Reviewed compact display spacing was not safe in this Word projection; normal editable leading is retained.");
        }
        sections.push({body:renderRange(segment.lead,bodyWidth,false,segment.newPage,true,leading),props:sectionProps("nextPage",undefined,segment.topInsetMm)});
      }
      const leftGroup=reviewedRegions?.groups.find(g=>g.segment===segmentIndex&&g.region==="left"),leftLeading=new Map<string,number>();
      if(leftGroup&&panel&&padding){
       const translated=reviewedNativeAuthoredRegion(leftGroup,segment.left,design,leftInner/20,historicalEmbeddingEnabled);
       if(translated){for(const [id,row] of translated){leftLeading.set(id,row.line);nativeAnchorBefore.set(id,row.beforePt);}warnings.add("Reviewed literal shaded source panel intervals use exact pinned native geometry and editable proportional leading; receiving applications may reflow.");}
      }
      let first=renderRange(segment.left,leftInner,hasLead,segment.newPage&&!hasLead,true,leftLeading);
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
      // Continuous section page margins must not alter the full-width lead.
      // Keep two editable native columns summing to the original paper width,
      // but reserve the source's trailing whitespace as a right-only normal
      // paragraph indent. Native right tabs/list marks use the usable span.
      const rightProof=reviewedRegions?.rightEntries?.find(r=>r.segment===segmentIndex);
      const second=renderRange(segment.right,rightWidth,hasLead,false,true,new Map(),endInset,rightProof?{proof:rightProof,heading:segment.right[0]}:undefined);
      if(endInset)warnings.add("Reviewed right-column trailing inset is editable native paragraph indentation, rounded to twentieths of a point.");
      // The explicit column break is part of the first real right-column
      // paragraph. It preserves the canonical order and native text edits.
      const columnBreak='<w:r><w:br w:type="column"/></w:r>';
      const next=second.replace("</w:pPr>","</w:pPr>"+columnBreak);
      sections.push({body:first+next,props:sectionProps(hasLead?"continuous":"nextPage",{left:leftWidth,right:rightWidth+endInset,gutter},segment.topInsetMm)});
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
    reviewedLeading=nativeAnchorLeading;
    reviewedBodyFlow=Boolean(anchor)&&!picture&&!design.flowPlan&&!design.layout;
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
  const historical=historicalWordRequest(historicalFaces,[...families]);
  for (const family of families) {
    const reviewed=wordHistoricalFamily(family);
    if(reviewed)warnings.add(`Word requests ${reviewed.fontFamily} for reviewed ${reviewed.versionId}. Without licensed font embedding it may use another installed version; exact version is not guaranteed.`);
    else warnings.add(`Word requests the ${family} font. Fonts are not embedded; Word may substitute an installed font. Actual substitution and pagination depend on the receiving application.`);
  }
  return {parts,warnings:[...warnings],historical,separatorRequests};
}

export type WordHistoricalEmbeddingOptions={historicalFonts:HistoricalWordAssets};
export type WordNativeAdvanceOptions={nativeAdvanceFaces:ReadonlyMap<string,VerifiedFace>};
export type WordDocxOptions=Partial<WordHistoricalEmbeddingOptions & WordNativeAdvanceOptions>;
const separatorFaceKey=(face:{family:string;weight:400|700;italic:boolean})=>"separator:"+JSON.stringify([face.family,face.weight,face.italic]);
export function hasWordNativeAdvances(draft:DocxDraft){
  if(applicableNativeAdvanceWitnesses(draft))return true;
  return planResumeDocx(draft).separatorRequests.size>0;
}
export async function prepareWordNativeAdvances(draft:DocxDraft,fetcher?:(asset:string,init?:RequestInit)=>Promise<Response>):Promise<WordNativeAdvanceOptions>{
 const witness=applicableNativeAdvanceWitnesses(draft),result=new Map<string,VerifiedFace>(),loaded=new Map<string,VerifiedFace|undefined>();
 for(const row of [...(witness?.rows??[]),...(witness?.titleRows??[]),...(witness?.texGlue?.rows??[]),...(witness?.texMarkedGlue?.rows??[]),...(witness?.texLinkedBullets??[])]){
  const key=JSON.stringify([row.font,row.weight,row.italic]);
  if(!loaded.has(key))loaded.set(key,await loadNativeAdvanceFace({family:row.font,weight:row.weight,italic:row.italic},fetcher));
  const face=loaded.get(key);if(face&&face.identity.sha256===row.assetSha256)result.set(row.blockId,face);
 }
 const requests=planResumeDocx(draft).separatorRequests;
 if(requests.size<=12)for(const [key,request] of requests){
  const faceKey=JSON.stringify([request.family,request.weight,request.italic]);
  if(!loaded.has(faceKey))loaded.set(faceKey,await loadNativeAdvanceFace(request,fetcher));
  const face=loaded.get(faceKey);if(face)result.set(key,face);
 }
 return {nativeAdvanceFaces:result};
}
/** Expose exactly the requested reviewed aliases/face styles, before fetching.
 * Never load or embed the ordinary current font versions implicitly. */
export function inspectWordHistoricalRequirements(draft:DocxDraft){return historicalWordRequirements(planResumeDocx(draft).historical);}
export async function prepareWordHistoricalEmbedding(draft:DocxDraft,fetcher?:(asset:string,init?:RequestInit)=>Promise<Response>):Promise<WordHistoricalEmbeddingOptions>{
  return {historicalFonts:await loadHistoricalWordAssets(planResumeDocx(draft).historical,fetcher)};
}
/** Pure preflight on the exact selected snapshot. For explicit optional
 * embedding, perform the identical bounded compression/cap check. */
export function inspectResumeDocx(draft:DocxDraft,options?:WordDocxOptions):string[]{
  return options?encodeResumeDocx(draft,options).warnings:planResumeDocx(draft).warnings;
}

/** Serialize only an already-authorized, explicitly selected snapshot.
 * Optional reviewed historical embedding is never enabled implicitly. */
export function encodeResumeDocx(draft:DocxDraft,options?:WordDocxOptions) {
  const {parts,warnings,historical}=planResumeDocx(draft,options?.historicalFonts,options?.nativeAdvanceFaces);
  if(!options?.historicalFonts)return {bytes:zip(parts),warnings};
  if(!historical.faces.length){
    if(options.historicalFonts.size)throw Error("No reviewed historical Word font is selected.");
    return {bytes:zip(parts),warnings};
  }
  const withFonts=addHistoricalWordParts(parts,historical,options.historicalFonts);
  const bytes=zipSync(withFonts,{level:9,mtime:new Date(1980,0,1)});
  if(bytes.byteLength>WORD_EXPORT_MAX_BYTES)throw Error("Reviewed historical Word font embedding exceeds the existing 1 MB transfer limit. Export without embedding or use fewer exact face styles.");
  const adjusted=warnings.filter(w=>!w.includes("Without licensed font embedding"));
  adjusted.push("The selected reviewed historical font versions are embedded as original licensed editable fonts with full license text. Receiving application support and pagination may still differ.");
  return {bytes,warnings:adjusted};
}
