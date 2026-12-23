import type {ResumeNode} from "../packages/domain/types.ts";
import {inlineHeadingPair} from "../packages/domain/inline-heading.ts";

/** Only adjacent physical rows within the already resolved render region are
 * considered. Keep the original heading row (including its styling) intact
 * for independent selection, terminal fragmentation and ordinary fallback. */
export function joinInlineHeadingRows<Row extends {id:string;inlineHeading?:Row}>(
 rows:readonly {node:ResumeNode;row:Row;barrierBefore?:boolean}[],
 supported:(previous:Row,heading:Row)=>boolean,
):Row[]{
 const output:Row[]=[];
 for(let i=0;i<rows.length;i++){
  const current=rows[i],previous=rows[i-1],prior=output.at(-1);
  if(previous&&prior?.id===previous.row.id&&!prior.inlineHeading&&!current.barrierBefore&&
    inlineHeadingPair(previous.node,current.node)&&supported(prior,current.row)){
    output[output.length-1]={...prior,inlineHeading:current.row};
  }else output.push(current.row);
 }
 return output;
}

/** An ordinary justified paragraph has a naturally ragged last line. The
 * inline heading extends that line without introducing a forced justification
 * mode, extra wrapper or semantic row. Other alignment combinations remain
 * separate. */
export function supportsInlineHeadingAlignment(previous:unknown,heading:unknown):boolean{
 return (previous==="left"||previous==="justify")&&heading==="left";
}
