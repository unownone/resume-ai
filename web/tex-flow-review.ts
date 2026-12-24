import { stageImport,type ImportEvidence } from "../server/import-evidence.ts";
import { validateEditableFlowPlan,flowLimits,type EditableFlowPlan } from "../packages/domain/flow-layout.ts";
import {historicalPortableFamilies} from "../packages/fonts/historical.ts";
import registry from "../packages/fonts/source-font-versions.json" with {type:"json"};
import type { TexSourceFlow } from "../packages/latex/static-flow.ts";
import type { ResumeNode,ResumeDesign } from "../packages/domain/types.ts";
type Ref={sourceId:string;blockId:string;page?:number};
type Source={evidence:ImportEvidence|null;sourceFlow?:TexSourceFlow};
const equal=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const shape=(nodes:readonly ResumeNode[]):unknown=>nodes.map(n=>({id:n.id,type:n.type,kind:n.kind,text:n.text,richText:n.richText,dates:n.dates,detail:n.trailingDetail?.text,hidden:!!n.hidden,children:shape(n.children??[])}));

/** Review must retain exact source, every root's complete descendants, and
 * accepted physical design. No group crosses an authored region or page. */
export function proposeTexEditableFlow(source:Source,review:ImportEvidence,refs:readonly Ref[],children:readonly ResumeNode[],design:Partial<ResumeDesign>):EditableFlowPlan|undefined{
 const proof=source.sourceFlow;if(!proof||review.format!=="latex"||!equal(source.evidence,review)||design.paper!==proof.paper||design.layout)return;
 if(Object.entries(proof.margins).some(([key,value])=>design[key as keyof ResumeDesign]!==value))return;
 if(!equal(proof.rowIds,review.rows.map(r=>r.sourceId)))return;
 const staged=stageImport(review),refShape=(r:readonly Ref[])=>r.map(({sourceId,blockId,page})=>({sourceId,blockId,page}));
 if(!equal(shape(children),shape(staged.children))||!equal(refShape(refs),refShape(staged.provenance)))return;
 const idByBlock=new Map(refs.map(r=>[r.blockId,r.sourceId]));
 const groups=new Map<string,string[]>();
 for(const root of children){
  const ids:string[]=[];
  function walk(n:ResumeNode){const id=idByBlock.get(n.id);if(id)ids.push(id);for(const child of n.children??[])walk(child);}
  walk(root);if(!ids.length)return;groups.set(root.id,ids);
 }
 if(!equal([...groups.values()].flat(),proof.rowIds))return;
 const used=new Set<string>();
 function roots(ids:string[]){const result:string[]=[];let current=0;
  for(const [root,rows] of groups)if(rows.some(r=>ids.includes(r))){
   if(used.has(root)||!equal(rows,ids.slice(current,current+rows.length)))return;
   used.add(root);result.push(root);current+=rows.length;
  }
  return current===ids.length?result:undefined;
 }
 const result:EditableFlowPlan=[];
 // A source family name is not version evidence. Only an explicitly selected
 // licensed, pinned historical face supplies the exact ordinary space glyph
 // advance. No default-family guess, measured fitting or source PDF required.
 const glue=proof.columnEndGlue;
 const selected=design.font&&historicalPortableFamilies[design.font];
 const matching=glue&&selected&&selected.fontFamily===glue.font&&design.size===glue.sizePt?
  registry.records.filter(f=>f.kind==="historical"&&f.versionId===selected.versionId&&f.weight===400&&f.style==="normal"&&f.fontFamily===glue.font):[];
 const regular=matching.length===1?matching[0]:undefined;
 const endInset=regular&&glue?Math.round(glue.sizePt*regular.widths["32"]/regular.unitsPerEm*10000)/10000:0;
 for(const segment of proof.segments){
  if(segment.mode==="single"){const blocks=roots(segment.blocks);if(!blocks)return;result.push({...segment,blocks});}
  else {const lead=roots(segment.lead),left=roots(segment.left),right=roots(segment.right);if(!lead||!left||!right)return;const adjust=Number.isFinite(endInset)&&endInset>0&&endInset<=flowLimits.maxRightEndInsetPt&&segment.gutterPt-endInset>=flowLimits.minGutterPt;
   result.push({...segment,lead,left,right,...(adjust?{gutterPt:Math.round((segment.gutterPt-endInset)*10000)/10000,rightEndInsetPt:endInset}:{})});}
 }
 return validateEditableFlowPlan(children,result)?result:undefined;
}


/** Consent binds exact reviewed source and current physically validated flow.
 * Independent ink/date/typography controls may change line metrics, but they
 * do not change this authored region membership. Actual render fit remains
 * independently verified by Preview; changed paper, margins, layout, source
 * rows, provenance or plan invalidate this consent. */
export function texFlowConsentKey(review:ImportEvidence|null,refs:readonly Ref[],plan:EditableFlowPlan|undefined,design:Partial<ResumeDesign>|null):string{
 if(!review||!plan||!design)return "";
 const {paper,layout,margin,marginTop,marginRight,marginBottom,marginLeft}=design;
 return JSON.stringify([review,refs,plan,{paper,layout,margin,marginTop,marginRight,marginBottom,marginLeft}]);
}
