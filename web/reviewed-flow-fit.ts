/** A reviewed page is used only if all its original editable rows fit in
 * natural unscaled layout. Never squeeze, crop, or roll a column independently. */
export function fitsReviewedFlow(used: number, available: number): boolean {
  return Number.isFinite(used) && Number.isFinite(available) &&
    used >= 0 && available > 0 && used <= available;
}


/** A reviewed right-end column inset is physical source glue, not a document
 * margin. It consumes only the track envelope, leaving full-width lead rows. */
type ColumnGeometry={leftFraction:number;gutterPt:number;rightEndInsetPt?:number};
type HorizontalBounds={left:number;right:number};
export function reviewedColumnGridStyle(segment:ColumnGeometry) {
 const pxPerPt=96/72;
 return {"--tracks":"minmax(0,"+segment.leftFraction+"fr) minmax(0,"+(1-segment.leftFraction)+"fr)",
   "--reviewed-gutter":segment.gutterPt*pxPerPt+"px",
   ...(segment.rightEndInsetPt===undefined?{}:{"--reviewed-right-end-inset":segment.rightEndInsetPt*pxPerPt+"px"})};
}
/** Verify measured physical tracks against the authored geometry before any
 * inset-bearing reviewed page can render or export. All coordinates are pt
 * in the same unscaled frame; background/panel padding stays inside a track. */
export function matchesReviewedColumnGeometry(segment:ColumnGeometry,body:HorizontalBounds,lead:HorizontalBounds,left:HorizontalBounds,right:HorizontalBounds):boolean {
 const inset=segment.rightEndInsetPt??0,gutter=segment.gutterPt,fraction=segment.leftFraction;
 if(![inset,gutter,fraction,body.left,body.right,lead.left,lead.right,left.left,left.right,right.left,right.right].every(Number.isFinite)||
   inset<0||inset>8||gutter<0||fraction<=0||fraction>=1)return false;
 const span=body.right-body.left-inset-gutter;
 if(span<=0||left.right<=left.left||right.right<=right.left)return false;
 const split=body.left+span*fraction,close=(a:number,b:number)=>Math.abs(a-b)<=.25;
 return close(lead.left,body.left)&&close(lead.right,body.right)&&close(left.left,body.left)&&
   close(left.right,split)&&close(right.left,split+gutter)&&close(right.right,body.right-inset);
}
