/**
 * Native projection of a previously reviewed source first/next baseline pair.
 * These dimensions are zero-width minimum struts, not clipping rectangles:
 * TeX retains the real height and depth of every glyph and wraps normally.
 * No glyph size, width, tracking, text, or native line leading is changed.
 */
export type NativeDisplayProjection = {
  sourceFirstBaselinePt:number; sourceNextBaselinePt:number; baseTopInsetMm:number;
};
type LineBox={height:number;depth:number};
export function nativeFirstDisplayBox(
  source:NativeDisplayProjection, first:LineBox|undefined, next:LineBox|undefined, nextGap:number,
):LineBox|undefined{
  if(!first||!next||![source.sourceFirstBaselinePt,source.sourceNextBaselinePt,source.baseTopInsetMm,
    first.height,first.depth,next.height,next.depth,nextGap].every(Number.isFinite)||
    first.height<=0||next.height<=0||first.depth<0||next.depth<0||nextGap<0||nextGap>80||
    source.baseTopInsetMm<0||source.baseTopInsetMm>60)return;
  const height=source.sourceFirstBaselinePt-source.baseTopInsetMm*72/25.4;
  const depth=source.sourceNextBaselinePt-source.sourceFirstBaselinePt-nextGap-next.height;
  const originalHeight=first.height+first.depth,proposedHeight=height+depth;
  const reduction=originalHeight-proposedHeight;
  // The proof is local to a large display line, and permits only small,
  // positive, source-measured adjustments. Ordinary native wrapping/ink
  // determines the final bounds if content extends beyond either strut.
  if(height<=0||depth<0||originalHeight<18||originalHeight>90||
    Math.abs(height-first.height)>8||Math.abs(depth-first.depth)>8||
    reduction<.3||reduction>8||reduction>originalHeight*.25)return;
  return {height,depth};
}
