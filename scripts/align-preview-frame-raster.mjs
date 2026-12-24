import assert from "node:assert/strict";
function snapshot(el){
 const paper=el.querySelector(".resume-sheet");if(!paper)throw Error("Missing physical paper");
 const b=paper.getBoundingClientRect(),f=el.getBoundingClientRect(),relative=r=>[r.x-b.x,r.y-b.y,r.width,r.height];
 const nodes=[...paper.querySelectorAll("*")];
 if(nodes.length>16000)throw Error("Too many visible page elements for exact raster witness");
 return {paper:{x:b.x,y:b.y,width:b.width,height:b.height},
  clip:{box:relative(f),overflow:getComputedStyle(el).overflow,background:getComputedStyle(paper).backgroundColor},
  text:paper.innerText,elements:nodes.map(n=>{
   const css=getComputedStyle(n),box=n.getBoundingClientRect(),rects=[...n.getClientRects()];
   // A display:none editor control, its icon descendants, or display:contents
   // element can have no layout boxes. CSSOM returns literal viewport-zero
   // (not a paper coordinate). Retain full identity, style and absolute-zero
   // witness for these elements;
   // comparing relative positions of this sentinel is not physical geometry.
   const zeroGeometry=rects.length===0&&[box.x,box.y,box.width,box.height].every(v=>v===0);
   return {tag:n.tagName,class:n.getAttribute("class"),display:css.display,visibility:css.visibility,zeroGeometry,
    box:zeroGeometry?[box.x,box.y,box.width,box.height]:relative(box),
    rects:rects.map(relative)};
  })};
}
// Translate the clipping frame and its unchanged physical sheet together.
// Moving only the child under overflow:clip can discard a fractional paper
// edge and expose the surrounding workspace in the final screenshot row.
export async function alignPreviewFrameRaster(frame){
 const before=await frame.evaluate(snapshot);
 const old=await frame.evaluate((el,paper)=>{
  const css=getComputedStyle(el);
  if(css.transform!=="none"||!["relative","absolute"].includes(css.position))throw Error("Raster frame is not safely positionable");
  const old=Object.fromEntries(["left","top"].map(key=>[key,{value:el.style.getPropertyValue(key),priority:el.style.getPropertyPriority(key)}]));
  // A transform may composite an already fractional raster. Position the
  // real clipping frame at integer layout coordinates instead.
  const left=parseFloat(css.left)||0,top=parseFloat(css.top)||0;
  el.style.setProperty("left",left+Math.round(paper.x)-paper.x+"px","important");
  el.style.setProperty("top",top+Math.round(paper.y)-paper.y+"px","important");
  return old;
 },before.paper);
 const same=(a,b)=>a.length===b.length&&a.every((n,i)=>Math.abs(n-b[i])<.01);
 const existing=({paper,clip,text,elements})=>{
  assert(same([paper.width,paper.height],[before.paper.width,before.paper.height]),"Raster translation changed physical paper dimensions");
  assert(same(clip.box,before.clip.box)&&clip.overflow===before.clip.overflow&&clip.background===before.clip.background,"Raster translation changed paper clipping or background");
  assert.equal(text,before.text,"Raster translation changed page text");
  assert(elements.length===before.elements.length&&elements.every((e,i)=>{
   const prior=before.elements[i];
   return e.tag===prior.tag&&e.class===prior.class&&e.display===prior.display&&e.visibility===prior.visibility&&e.zeroGeometry===prior.zeroGeometry&&same(e.box,prior.box)&&
     e.rects.length===prior.rects.length&&e.rects.every((r,j)=>same(r,prior.rects[j]));
  }),"Raster translation changed relative content geometry");
 };
 const verify=async()=>{
  const measured=await frame.evaluate(snapshot);existing(measured);
  const {paper}=measured;
  assert(Math.abs(paper.x-Math.round(paper.x))<.01&&Math.abs(paper.y-Math.round(paper.y))<.01,"Raster origin was not aligned");
 };
 const restore=async()=>{
  await frame.evaluate((el,prior)=>{for(const [key,s] of Object.entries(prior)){if(s.value)el.style.setProperty(key,s.value,s.priority);else el.style.removeProperty(key);}},old);
  existing(await frame.evaluate(snapshot));
 };
 try{await verify();}catch(error){await restore();throw error;}
 return {width:before.paper.width,height:before.paper.height,verify,restore};
}
