import { stageImport, type ImportEvidence } from "../server/import-evidence.ts";
import type { ResumeNode, ResumeDesign, Typography, DateTypography, PaperSize } from "../packages/domain/types.ts";
import { pdfSupportedFamily } from "../packages/fonts/catalog.ts";
import type { TexSourceRowTypography } from "../packages/latex/static-typography.ts";
import { edgeMarginMm } from "../packages/domain/page-design.ts";

type RowProof=Readonly<Record<string,TexSourceRowTypography>>;
type SourceDesign=Partial<Pick<ResumeDesign,"font"|"size"|"marginTop"|"marginRight"|"marginBottom"|"marginLeft">>;
export type TexTypographySource={evidence:ImportEvidence;sourceTypography:RowProof;sourceDesign?:SourceDesign;declaredPaper?:PaperSize};
type Ref={sourceId:string;blockId:string;page?:number};
type RowProposal={sourceId:string;blockId:string;typography:Typography};
type GapProposal={sourceId:string;blockId:string;previousSourceId:string;spaceBefore:number};
export type TexTypographyProposal={rows:RowProposal[];gaps:GapProposal[];design:SourceDesign;margins?:SourceDesign;date?:DateTypography};
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const bounded=(x:unknown,min:number,max:number):x is number=>typeof x==="number"&&Number.isFinite(x)&&x>=min&&x<=max;
const font=(x:unknown):x is string=>typeof x==="string"&&pdfSupportedFamily(x);
const shape=(nodes:readonly ResumeNode[]):unknown=>nodes.map(n=>({id:n.id,type:n.type,kind:n.kind,text:n.text,richText:n.richText,dates:n.dates,hidden:!!n.hidden,children:shape(n.children??[])}));
const empty=():TexTypographyProposal=>({rows:[],gaps:[],design:{}});
const fields=["font","size","weight","lineHeight","italic"] as const;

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
   }
   const inherits=node.type==="section"||node.type==="header";
   for(const field of fields){
    if(inherits&&!nested.has(field))delete t[field];
    if((node.text.trim()&&t[field]===undefined)||!nested.has(field))coverage.delete(field);
   }
   if(id&&Object.keys(t).length){const proposal={sourceId:id,blockId:node.id,typography:t};result.rows.push(proposal);byBlock.set(node.id,proposal);}
  }
  return coverage;
 }
 walk(children,[]);
 const declared=source.sourceDesign;
 if(font(declared?.font))result.design.font=declared.font;
 if(bounded(declared?.size,6,60))result.design.size=declared.size;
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
  dateTokens.push({font:p.font,size:p.size,italic:p.italic});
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
 return result;
}

export function applyTexTypography(nodes:readonly ResumeNode[],proposal:TexTypographyProposal,spacing=false):ResumeNode[]{
 const styles=new Map(proposal.rows.map(p=>[p.blockId,p.typography]));
 const gaps=new Map(spacing?proposal.gaps.map(p=>[p.blockId,p.spaceBefore]):[]);
 return nodes.map(n=>({...n,...((styles.has(n.id)||gaps.has(n.id))?{typography:{...n.typography,...styles.get(n.id),
   ...(gaps.has(n.id)?{spaceBefore:gaps.get(n.id)}:{})}}:{}),...(n.children?{children:applyTexTypography(n.children,proposal,spacing)}:{})}));
}
