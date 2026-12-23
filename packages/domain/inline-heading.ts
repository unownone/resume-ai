import type {ResumeNode} from "./types.ts";

/** A layout relation retains the section's semantic node. Call only with
 * consecutive visible, text-bearing nodes from a single resolved region.
 * A stale relation after reordering, hiding, or selecting a subset falls
 * back to ordinary separate paragraphs rather than duplicating text. */
export function inlineHeadingPair(previous:ResumeNode|undefined,heading:ResumeNode|undefined):boolean{
 if(!previous||!heading||previous.hidden||heading.hidden||heading.type!=="section"||heading.inlineAfter!==previous.id||previous.id===heading.id||
    previous.type!=="paragraph"||previous.children?.length||previous.pageBreakBefore||previous.dividerAfter||previous.trailingDetail||previous.dates||previous.style||
    heading.pageBreakBefore||heading.trailingDetail||heading.dates||heading.style||heading.typography?.spaceBefore!==0||
    !previous.text?.trim()||!heading.text?.trim()||/[\r\n]/u.test(previous.text)||/[\r\n]/u.test(heading.text)||
    previous.text!==previous.text.trim()||heading.text!==heading.text.trim())return false;
 return true;
}

/** Native writers consume one actual resolved region at a time, with a
 * depth-first visible reading order. Root section children can follow their
 * prior sibling section's last paragraph without flattening semantic nodes. */
export function inlineHeadingPairsForRegion(nodes:readonly ResumeNode[]):Map<string,ResumeNode>{
 const result=new Map<string,ResumeNode>();let previous:ResumeNode|undefined;
 const visit=(list:readonly ResumeNode[],root:boolean)=>{
   for(const n of list){
     if(n.hidden){previous=undefined;continue;}
     if(n.text?.trim()){
       if(root&&inlineHeadingPair(previous,n))result.set(previous!.id,n);
       previous=n;
     }
     if(n.children?.length)visit(n.children,false);
   }
 };
 visit(nodes,true);return result;
}
