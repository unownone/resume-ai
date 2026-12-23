/** CSS-like first/last line-box dimensions from a verified, packaged static
 * TrueType face. No font fetching, execution or guessed fallback metrics.
 * Glyphs may exceed the line box; TeX keeps their actual extents. */
export function portableFaceMetrics(face:Uint8Array|undefined):{ascent:number;descent:number}|undefined{
  if(!face||face.byteLength<12||face.byteLength>2_000_000)return;
  const view=new DataView(face.buffer,face.byteOffset,face.byteLength);
  if(view.getUint32(0)!==0x00010000)return;
  const count=view.getUint16(4);
  if(!count||count>100||12+count*16>face.byteLength)return;
  let head:number|undefined,hhea:number|undefined;
  for(let i=0;i<count;i++){
    const at=12+i*16,tag=view.getUint32(at),offset=view.getUint32(at+8),length=view.getUint32(at+12);
    if(offset>face.byteLength||length>face.byteLength-offset)return;
    if(tag===0x68656164){if(head!==undefined||length<20)return;head=offset;}
    if(tag===0x68686561){if(hhea!==undefined||length<10)return;hhea=offset;}
  }
  if(head===undefined||hhea===undefined)return;
  const units=view.getUint16(head+18),ascent=view.getInt16(hhea+4),descent=-view.getInt16(hhea+6);
  if(units<16||units>16384||ascent<=0||descent<0||ascent>units*2||descent>units*2)return;
  return {ascent:ascent/units,descent:descent/units};
}
export function portableLineBox(
  face: Uint8Array | undefined, size: number, lineHeight: number,
): { height: number; depth: number } | undefined {
  if(!Number.isFinite(size)||size<=0||!Number.isFinite(lineHeight)||lineHeight<=0)return;
  const metrics=portableFaceMetrics(face);
  if(!metrics)return;
  const height=(lineHeight+(metrics.ascent-metrics.descent)*size)/2,depth=lineHeight-height;
  if(!Number.isFinite(height)||height<=0||depth<0)return;
  return {height,depth};
}

/** Canonical 96-dpi editor line-box projection for independently verified
 * static font families. Blink rounds font ascent down and descent up to
 * whole CSS pixels, then floors the half-leading offset. Keep total requested
 * physical leading intact; no clipping, forced fit or content coordinates.
 * This is deliberately separate from continuous native metrics. */
export function portableEditorLineBox(face:Uint8Array|undefined,size:number,lineHeight:number):{height:number;depth:number}|undefined{
  const metrics=portableFaceMetrics(face);
  if(!metrics||!Number.isFinite(size)||size<=0||!Number.isFinite(lineHeight)||lineHeight<=0)return;
  const px=4/3,epsilon=1e-7;
  const ascent=Math.floor(metrics.ascent*size*px+epsilon),descent=Math.ceil(metrics.descent*size*px-epsilon);
  const offset=Math.floor((lineHeight*px-ascent-descent)/2+epsilon);
  const height=(ascent+offset)/px,depth=lineHeight-height;
  return height>0&&depth>=0?{height,depth}:undefined;
}
