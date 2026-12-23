import { stageImport, type ImportEvidence } from "../server/import-evidence.ts";
import type { ResumeNode, ResumeDesign, Typography, DateTypography, PaperSize } from "../packages/domain/types.ts";
import { pdfSupportedFamily } from "../packages/fonts/catalog.ts";
import type { TexSourceRowTypography } from "../packages/latex/static-typography.ts";
import type {TexSourceFlow} from "../packages/latex/static-flow.ts";
import { edgeMarginMm } from "../packages/domain/page-design.ts";

type RowProof=Readonly<Record<string,TexSourceRowTypography>>;
type SourceDesign=Partial<Pick<ResumeDesign,"font"|"size"|"marginTop"|"marginRight"|"marginBottom"|"marginLeft">> & {linkStyle?:{color:string;underlineLinks:false}};
export type TexTypographySource={evidence:ImportEvidence;sourceTypography:RowProof;sourceDesign?:SourceDesign;declaredPaper?:PaperSize;sourceFlow?:TexSourceFlow};
type Ref={sourceId:string;blockId:string;page?:number};
type RowProposal={sourceId:string;blockId:string;typography:Typography};
type GapProposal={sourceId:string;blockId:string;previousSourceId:string;spaceBefore:number};
export type TexPitchProposal={sourceId:string;blockId:string;previousSourceId:string;previousBlockId:string;distancePt:number;basis:NonNullable<TexSourceRowTypography["baselinePitch"]>["basis"]};
export type TexDividerProposal={sourceId:string;blockId:string;color:string;widthPt:number;baselineDistancePt:number};
export type TexTopSkipProposal={sourceId:string;blockId:string;distancePt:number;basis:"literal-article-first-display"|"literal-article-page-heading"};
export type TexTypographyProposal={topSkip?:TexTopSkipProposal;pageTopSkips?:TexTopSkipProposal[];rows:RowProposal[];gaps:GapProposal[];pitches:TexPitchProposal[];dividers:TexDividerProposal[];design:SourceDesign;margins?:SourceDesign;date?:DateTypography;linkStyle?:{color:string;underlineLinks:false}};
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const bounded=(x:unknown,min:number,max:number):x is number=>typeof x==="number"&&Number.isFinite(x)&&x>=min&&x<=max;
const font=(x:unknown):x is string=>typeof x==="string"&&pdfSupportedFamily(x);
const shape=(nodes:readonly ResumeNode[]):unknown=>nodes.map(n=>({id:n.id,type:n.type,kind:n.kind,text:n.text,richText:n.richText,dates:n.dates,hidden:!!n.hidden,children:shape(n.children??[])}));
const empty=():TexTypographyProposal=>({rows:[],gaps:[],pitches:[],dividers:[],design:{}});
const fields=["font","size","weight","lineHeight","italic","color","letterSpacing","align"] as const;

/** This is a local, revision-bound proposal only. No source metadata is part
 * of the imported transport or saved canonical tree until explicitly accepted.
 * An edited source row or changed row order invalidates the proof rather than
 * reassigning formatting by text coincidence. */
export function proposeTexTypography(source:TexTypographySource,review:ImportEvidence,refs:readonly Ref[],children:readonly ResumeNode[],paper?:PaperSize):TexTypographyProposal{
 if(source.evidence.format!=="latex"||review.format!=="latex"||!same(source.evidence,review))return empty();
 const staged=stageImport(review);
 const refShape=(p:readonly Ref[])=>p.map(({sourceId,blockId,page})=>({sourceId,blockId,page}));
 if(!same(shape(staged.children),shape(children))||!same(refShape(staged.provenance),refShape(refs)))return empty();
 const refMap=new Map(refs.map(p=>[p.blockId,p.sourceId]));
 const result=empty(),byBlock=new Map<string,RowProposal>();
 const occurrences=new Map<string,{node:ResumeNode;parent?:ResumeNode;ancestors:ResumeNode[]}>();
 // Each style field is independently safe only when any sharing parent has
 // complete descendant coverage. This avoids applying large/bold heading
 // typography to an unverified body row through the tree.
 function walk(nodes:readonly ResumeNode[],ancestors:ResumeNode[]):Set<keyof Typography>{
  const coverage=new Set<keyof Typography>(fields);
  for(const node of nodes){
   const parent=ancestors.at(-1);
   occurrences.set(node.id,{node,parent,ancestors});
   const nested=walk(node.children??[],[...ancestors,node]);
   const id=refMap.get(node.id),p=id?source.sourceTypography[id]:undefined;
   const t:Typography={};
   if(p){
    if(font(p.font))t.font=p.font;
    if(bounded(p.size,6,60))t.size=p.size;
    if(bounded(p.weight,100,900))t.weight=p.weight;
    if(bounded(p.lineHeight,1,3)&&t.size!==undefined)t.lineHeight=p.lineHeight;
    // An authored row has rich inline italic flags. Explicit false keeps
    // a verified nonitalic body separate from its parent.
    if(t.size!==undefined)t.italic=p.italic===true;
    if(p.color&&/^#[0-9a-f]{6}$/iu.test(p.color))t.color=p.color.toLowerCase();
    // A mixed linked list item can safely isolate its inherited default ink
    // only when the actual source marker's color is independently proved and
    // every visible source glyph already carries its own verified color.
    // This never recolors any literal linked or marked run.
    if(t.color===undefined&&node.type==="bullet"&&!node.dates&&!node.trailingDetail&&!node.children?.length&&
      p.itemize?.color&&/^#[0-9a-f]{6}$/iu.test(p.itemize.color)&&node.richText?.length&&
      node.richText.every(r=>!r.text.trim()||!!r.color&&/^#[0-9a-f]{6}$/iu.test(r.color)))t.color=p.itemize.color.toLowerCase();
    if(p.letterSpacing===0&&t.font&&t.size!==undefined)t.letterSpacing=0;
    if(p.align==="justify"&&t.font&&t.size!==undefined&&(node.type==="paragraph"||node.type==="bullet")&&!node.dates&&!node.trailingDetail&&!node.children?.length&&node.text.trim().split(/\s+/u).length>1)t.align="justify";
   }
   const inherits=node.type==="section"||node.type==="header";
   for(const field of fields){
    if(inherits&&!nested.has(field))delete t[field];
    // Mixed explicit run ink independently isolates a child from parent ink;
    // no unknown visible run or unverified marker may silently inherit.
    const independentlyColored=field==="color"&&node.type!=="bullet"&&!node.dates&&!node.trailingDetail&&node.richText?.every(r=>!r.text.trim()||!!r.color&&/^#[0-9a-f]{6}$/iu.test(r.color));
    if((node.text.trim()&&t[field]===undefined&&!independentlyColored)||!nested.has(field))coverage.delete(field);
   }
   if(id&&Object.keys(t).length){const proposal={sourceId:id,blockId:node.id,typography:t};result.rows.push(proposal);byBlock.set(node.id,proposal);}
  }
  return coverage;
 }
 walk(children,[]);
 const declared=source.sourceDesign;
 if(font(declared?.font))result.design.font=declared.font;
 if(bounded(declared?.size,6,60))result.design.size=declared.size;
 if(declared?.linkStyle?.underlineLinks===false&&/^#[0-9a-f]{6}$/iu.test(declared.linkStyle.color)&&review.rows.some(r=>r.runs.some(run=>run.link?.evidence==="explicit-source")))result.linkStyle={color:declared.linkStyle.color.toLowerCase(),underlineLinks:false};
 const edges=["marginTop","marginRight","marginBottom","marginLeft"] as const;
 if(paper&&paper===source.declaredPaper&&declared&&edges.every(e=>bounded(declared[e],edgeMarginMm.min,edgeMarginMm.max)))
  result.margins=Object.fromEntries(edges.map(e=>[e,declared[e]]));
 const dateTokens:DateTypography[]=[];
 const dated=review.rows.filter(r=>r.date);
 for(const row of dated){
  const p=source.sourceTypography[row.sourceId]?.date;
  const block=refs.find(r=>r.sourceId===row.sourceId)?.blockId;
  const node=block&&occurrences.get(block)?.node;
  if(!p||!font(p.font)||!bounded(p.size,6,60)||typeof p.italic!=="boolean"||
      !node||node.type!=="role"||node.dates!==row.date?.text||row.date?.basis!=="explicit-field")break;
  dateTokens.push({font:p.font,size:p.size,italic:p.italic,...(p.color&&/^#[0-9a-f]{6}$/iu.test(p.color)?{color:p.color.toLowerCase()}:{})});
 }
 if(dateTokens.length&&dateTokens.length===dated.length&&dateTokens.every(p=>same(p,dateTokens[0])))result.date=dateTokens[0];
 for(const [i,row] of review.rows.entries()){
  const p=source.sourceTypography[row.sourceId],prev=review.rows[i-1];
  if(!prev||!p||!bounded(p.spaceBefore,0,80)||p.previousSourceId!==prev.sourceId||
     !["literal-item-gap","literal-list-boundary"].includes(p.gapBasis??""))continue;
  const a=refs.find(r=>r.sourceId===prev.sourceId),b=refs.find(r=>r.sourceId===row.sourceId);
  const first=a&&occurrences.get(a.blockId),second=b&&occurrences.get(b.blockId);
  if(!first||!second)continue;
  const x=byBlock.get(first.node.id)?.typography,y=byBlock.get(second.node.id)?.typography;
  if(!x?.size||x.size!==y?.size||!x.lineHeight||x.lineHeight!==y.lineHeight||!x.font||x.font!==y.font)continue;
  // Exact source relationship must still be represented by the staged tree.
  const enter=first.node.type==="role"&&second.node.type==="bullet"&&second.parent?.type==="list"&&
    second.ancestors.at(-2)===first.node&&second.parent.children?.[0]===second.node;
  const exit=first.node.type==="bullet"&&second.node.type==="role"&&first.parent?.type==="list"&&
    first.parent.children?.at(-1)===first.node&&first.ancestors.at(-2)?.type==="role"&&first.ancestors.at(-3)===second.parent;
  const sameList=first.node.type==="bullet"&&second.node.type==="bullet"&&first.parent?.type==="list"&&first.parent===second.parent&&
    first.parent.children?.indexOf(second.node)===first.parent.children!.indexOf(first.node)+1;
  if(!(p.gapBasis==="literal-item-gap"?sameList:enter||exit))continue;
  result.gaps.push({sourceId:row.sourceId,blockId:second.node.id,previousSourceId:prev.sourceId,spaceBefore:p.spaceBefore});
 }
 // Source baseline and divider evidence remains advisory. The caller must
 // measure the exact candidate lineboxes before applying normal-flow spacing.
 if(paper&&paper===source.declaredPaper)for(const [i,row] of review.rows.entries()){
  const proof=source.sourceTypography[row.sourceId],ref=refs.find(r=>r.sourceId===row.sourceId),node=ref&&occurrences.get(ref.blockId)?.node;
  if(!proof||!ref||!node||!byBlock.get(ref.blockId)?.typography.size||!byBlock.get(ref.blockId)?.typography.font)continue;
  const top=proof.topSkip;
  const first=byBlock.get(ref.blockId)?.typography;
  if(i===0&&children[0]?.id===ref.blockId&&result.margins&&top?.basis==="literal-article-first-display"&&bounded(top.distancePt,9.96,9.97)&&
    font(proof.font)&&first?.font===proof.font&&bounded(first?.size,10,60)&&first?.weight===700&&!first.italic&&node.type==="paragraph"&&!node.dates&&!node.trailingDetail)
    result.topSkip={sourceId:row.sourceId,blockId:ref.blockId,...top};
  if(i>0&&children.some(n=>n.id===ref.blockId)&&result.margins&&top?.basis==="literal-article-page-heading"&&bounded(top.distancePt,9.96,9.97)&&
    source.sourceFlow?.segments.some(s=>s.mode==="single"&&s.newPage&&s.blocks[0]===row.sourceId)&&
    font(proof.font)&&first?.font===proof.font&&bounded(first?.size,6,60)&&first?.weight===700&&!first.italic&&node.type==="section"&&!node.dates&&!node.trailingDetail)
    (result.pageTopSkips??=[]).push({sourceId:row.sourceId,blockId:ref.blockId,...top});
  const d=proof.divider;
  if(d&&node.type==="section"&&/^#[0-9a-f]{6}$/iu.test(d.color)&&bounded(d.widthPt,.25,3)&&bounded(d.baselineDistancePt,0,24))result.dividers.push({sourceId:row.sourceId,blockId:ref.blockId,...d});
  const pitch=proof.baselinePitch,previous=review.rows[i-1],previousRef=previous&&refs.find(r=>r.sourceId===previous.sourceId);
  if(pitch&&previous&&previousRef&&pitch.previousSourceId===previous.sourceId&&bounded(pitch.distancePt,.1,120)&&["literal-paragraph","literal-section-entry","literal-section-exit","literal-list-section-entry","literal-list-role-entry","literal-role-list-entry","literal-paragraph-list-entry","literal-list-paragraph-entry"].includes(pitch.basis)&&byBlock.get(previousRef.blockId)?.typography.size&&byBlock.get(previousRef.blockId)?.typography.font){
   if(pitch.basis==="literal-paragraph-list-entry"||pitch.basis==="literal-list-paragraph-entry"){
    // These two source pitches are measured relative to the preceding FINAL
    // baseline, not direct CSS gaps. Verify the exact staged sibling/list
    // relationship, uniform accepted style, and any explicit source region.
    const a=occurrences.get(previousRef.blockId),b=occurrences.get(ref.blockId),x=byBlock.get(previousRef.blockId)?.typography,y=byBlock.get(ref.blockId)?.typography;
    if(!a||!b||!x?.font||x.font!==y?.font||!x.size||x.size!==y?.size||!x.lineHeight||x.lineHeight!==y?.lineHeight)continue;
    const siblings=(owner:ResumeNode|undefined)=>owner?.children??children;
    const enter=a.node.type==="paragraph"&&!a.node.dates&&!a.node.trailingDetail&&!a.node.children?.length&&b.node.type==="bullet"&&b.parent?.type==="list"&&
      b.parent.children?.[0]===b.node&&b.ancestors.at(-2)===a.parent&&siblings(a.parent).indexOf(b.parent)===siblings(a.parent).indexOf(a.node)+1;
    const exit=a.node.type==="bullet"&&a.parent?.type==="list"&&a.parent.children?.at(-1)===a.node&&b.node.type==="paragraph"&&!b.node.dates&&!b.node.trailingDetail&&!b.node.children?.length&&
      y?.weight===700&&b.node.richText?.filter(r=>r.text.trim()).every(r=>r.bold&&!r.italic&&!r.href)&&a.ancestors.at(-2)===b.parent&&siblings(b.parent).indexOf(b.node)===siblings(b.parent).indexOf(a.parent)+1;
    if(!(pitch.basis==="literal-paragraph-list-entry"?enter:exit))continue;
    const regions=source.sourceFlow?.segments.flatMap(s=>s.mode==="single"?[s.blocks]:[s.lead,s.left,s.right]);
    if(regions&&regions.filter(r=>r.indexOf(previous.sourceId)>=0&&r.indexOf(row.sourceId)===r.indexOf(previous.sourceId)+1).length!==1)continue;
   }
   result.pitches.push({sourceId:row.sourceId,blockId:ref.blockId,previousSourceId:previous.sourceId,previousBlockId:previousRef.blockId,distancePt:pitch.distancePt,basis:pitch.basis});
  }
 }
 return result;
}

export function applyTexTypography(nodes:readonly ResumeNode[],proposal:TexTypographyProposal,spacing=false):ResumeNode[]{
 const styles=new Map(proposal.rows.map(p=>[p.blockId,p.typography]));
 const gaps=new Map(spacing?proposal.gaps.map(p=>[p.blockId,p.spaceBefore]):[]);
 return nodes.map(n=>({...n,...((styles.has(n.id)||gaps.has(n.id))?{typography:{...n.typography,...styles.get(n.id),
   ...(gaps.has(n.id)?{spaceBefore:gaps.get(n.id)}:{})}}:{}),...(n.children?{children:applyTexTypography(n.children,proposal,spacing)}:{})}));
}
