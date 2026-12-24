/** Local-only source graphics evidence. No PDF execution, rasterization, image
 * bytes or font binaries are exposed. Unsupported/clipped operations remain
 * review findings, never inferred editable decorations. */
export type PdfBox=[number,number,number,number];
export type PdfVisualElement={kind:"rule"|"border"|"image"|"filled-rect"|"unsupported-path";bbox:PdfBox;color?:string;strokeWidthPt?:number;pixelWidth?:number;pixelHeight?:number;paintIndex?:number};
export type PdfVisualPage={page:number;elements:PdfVisualElement[];complete:boolean;verifiedBorderlessLinks?:import("./pdf-link-decoration-review.ts").BorderlessLink[]};
export type PdfObservedText={text:string;bbox:PdfBox;start:number;end:number;sizePt?:number;faceName?:string;color?:string;wordAdvances?:import("./pdf-link-segments.ts").PdfWordAdvance[];paintIndex?:number};
export type PdfVisualEvidence={pages:PdfVisualPage[];rows:Record<string,PdfObservedText[]>;plainUnderlines?:Record<string,import("./pdf-plain-underline.ts").PdfPlainUnderline[]>;lexicalWords?:Record<string,import("./pdf-word-geometry.ts").PdfSourceWord[]>;fontResources?:Record<string,import("./pdf-font-version.ts").PdfFontResourceEvidence>;rowFontResources?:Record<string,string>;paintFontResources?:Record<string,import("./pdf-paint-font-evidence.ts").PdfPaintFontBinding>};
type Mat=[number,number,number,number,number,number];
type Ops=Record<string,number>;
const finite=(v:unknown):v is number=>typeof v==="number"&&Number.isFinite(v);
export const pdfColor=(v:unknown)=>typeof v==="string"&&/^#[0-9a-f]{6}$/iu.test(v)?v.toLowerCase():undefined;
const box=(v:unknown):PdfBox|undefined=>{
  if(!v||typeof v!=="object")return;
  if((v as ArrayLike<unknown>).length!==4)return;
  const a=Array.from(v as ArrayLike<unknown>);
  if(a.length===4&&a.every(finite)&&a[0]<=a[2]&&a[1]<=a[3])return a as PdfBox;
};
const near=(a:number,b:number)=>Math.abs(a-b)<=.025;
const matrix=(v:unknown):Mat|undefined=>{
  if(!v||typeof v!=="object")return;
  if((v as ArrayLike<unknown>).length!==6)return;
  const a=Array.from(v as ArrayLike<unknown>);
  if(a.length===6&&a.every(n=>finite(n)&&Math.abs(n)<=100000))return a as Mat;
};
function multiply(a:Mat,b:Mat):Mat{return [
  a[0]*b[0]+a[2]*b[1],a[1]*b[0]+a[3]*b[1],a[0]*b[2]+a[2]*b[3],a[1]*b[2]+a[3]*b[3],
  a[0]*b[4]+a[2]*b[5]+a[4],a[1]*b[4]+a[3]*b[5]+a[5],
];}
function rounded(n:number){return Math.round(n*1000)/1000;}
const paintOps=new Set(["stroke","closeStroke","fill","eoFill","fillStroke","eoFillStroke","closeFillStroke","closeEOFillStroke"]);
function straightPath(raw:unknown):{points:[number,number][];closed:boolean}|undefined{
  if(!Array.isArray(raw)||raw.length!==1||!raw[0]||typeof raw[0]!=="object")return;
  const length=(raw[0] as ArrayLike<unknown>).length;
  if(!Number.isInteger(length)||length<6||length>20)return;
  const data=Array.from(raw[0] as ArrayLike<unknown>);
  if(data.length<6||data.length>20||!data.every(finite))return;
  const points:[number,number][]=[];let closed=false;
  for(let i=0;i<data.length;){
    const op=data[i++];
    if(op===4&&data.slice(i).every(v=>v===4)){closed=true;break;}
    if((op!==0||points.length!==0)&&(op!==1||points.length===0)||i+2>data.length)return;
    points.push([data[i++],data[i++]]);
  }
  if(points.length<2||points.length>5)return;
  if(points.length>2&&near(points[0][0],points.at(-1)![0])&&near(points[0][1],points.at(-1)![1])){
    closed=true;points.pop();
  }
  return {points,closed};
}
export function readPdfVisualPage(
  page:number,list:{fnArray:ArrayLike<number>;argsArray:ArrayLike<unknown>},ops:Ops,
  convert:(x:number,y:number)=>number[],width:number,height:number,
):PdfVisualPage{
  const elements:PdfVisualElement[]=[];
  const result={page,elements,complete:true};
  if(!list.fnArray.length||list.fnArray.length>20_000||list.fnArray.length!==list.argsArray.length)return {...result,complete:false};
  const names=new Map(Object.entries(ops).map(([name,n])=>[n,name]));
  type State={ctm:Mat;fill?:string;stroke?:string;weight:number;known:boolean};
  let state:State={ctm:[1,0,0,1,0,0],fill:"#000000",stroke:"#000000",weight:1,known:true};
  const stack:State[]=[];
  function point(x:number,y:number){
    const m=state.ctm;
    return convert(m[0]*x+m[2]*y+m[4],m[1]*x+m[3]*y+m[5]);
  }
  const bounded=(points:number[][]):PdfBox|undefined=>{
    if(!points.length||!points.every(p=>p.length===2&&p.every(finite)))return;
    const b:PdfBox=[Math.min(...points.map(p=>p[0])),Math.min(...points.map(p=>p[1])),Math.max(...points.map(p=>p[0])),Math.max(...points.map(p=>p[1]))];
    if(b[0]<-.25||b[1]<-.25||b[2]>width+.25||b[3]>height+.25)return;
    return b.map(rounded) as PdfBox;
  };
  const transformedBox=(b:PdfBox)=>bounded([point(b[0],b[1]),point(b[0],b[3]),point(b[2],b[1]),point(b[2],b[3])]);
  const pageOrigin=convert(0,0),pageUnit=convert(0,1);
  const pointScale=Math.hypot(pageUnit[0]-pageOrigin[0],pageUnit[1]-pageOrigin[1]);
  const axisAligned=(m:Mat)=>near(m[1],0)&&near(m[2],0)&&Math.abs(m[0])>.001&&Math.abs(m[3])>.001;
  const add=(el:PdfVisualElement)=>{if(elements.length>=512){result.complete=false;return;}elements.push(el);};
  const invalidate=()=>{state.known=false;result.complete=false;};
  for(let i=0;i<list.fnArray.length;i++){
    const name=names.get(list.fnArray[i]),args=Array.isArray(list.argsArray[i])?list.argsArray[i] as unknown[]:[];
    switch(name){
      case "save":if(stack.length>=32)return {...result,complete:false};stack.push({...state,ctm:[...state.ctm]});break;
      case "restore":if(!stack.length)return {...result,complete:false};state=stack.pop()!;break;
      case "transform":{const m=matrix(args);if(!m){invalidate();break;}state.ctm=multiply(state.ctm,m);if(!matrix(state.ctm))invalidate();break;}
      case "setFillRGBColor":state.fill=pdfColor(args[0]);break;
      case "setStrokeRGBColor":state.stroke=pdfColor(args[0]);break;
      case "setFillColor":case "setFillColorN":case "setFillGray":case "setFillCMYKColor":case "setFillTransparent":state.fill=undefined;break;
      case "setStrokeColor":case "setStrokeColorN":case "setStrokeGray":case "setStrokeCMYKColor":case "setStrokeTransparent":state.stroke=undefined;break;
      case "setLineWidth":if(finite(args[0])&&args[0]>=0&&args[0]<=100)state.weight=args[0];else invalidate();break;
      case "clip":case "eoClip":case "setGState":case "paintFormXObjectBegin":case "paintFormXObjectEnd":case "beginGroup":case "endGroup":case "shadingFill":invalidate();break;
      case "constructPath":{
        const paint=finite(args[0])?names.get(args[0]):undefined;
        if(paint==="endPath"){result.complete=false;break;}
        if(!paint||!paintOps.has(paint)){result.complete=false;break;}
        const source=box(args[2]),bbox=source&&transformedBox(source);
        if(!bbox){result.complete=false;break;}
        const path=straightPath(args[1]),stroke=paint.toLowerCase().includes("stroke"),fill=paint.toLowerCase().includes("fill");
        const color=stroke?state.stroke:state.fill,w=bbox[2]-bbox[0],h=bbox[3]-bbox[1];
        const sx=Math.abs(state.ctm[0]),sy=Math.abs(state.ctm[3]);
        const lineWeight=stroke&&near(sx,sy)?rounded(state.weight*sx*pointScale):undefined;
        let kind:PdfVisualElement["kind"]="unsupported-path";
        if(state.known&&axisAligned(state.ctm)&&path&&source){
          const actual=bounded(path.points.map(([x,y])=>point(x,y)));
          if(actual&&actual.every((v,j)=>near(v,bbox[j]))){
            if(path.points.length===2&&stroke&&!path.closed&&(near(w,0)!==near(h,0)))kind="rule";
            else if(path.points.length===4&&path.closed&&w>.05&&h>.05){
              const pp=path.points.map(([x,y])=>point(x,y));
              const corners=new Set(pp.map(([x,y])=>near(x,bbox[0])?"L"+(near(y,bbox[1])?"T":near(y,bbox[3])?"B":"?"):near(x,bbox[2])?"R"+(near(y,bbox[1])?"T":near(y,bbox[3])?"B":"?"):"??"));
              const rectangular=corners.size===4&&[...corners].every(c=>!c.includes("?"))&&pp.every((p,j)=>near(p[0],pp[(j+1)%4][0])||near(p[1],pp[(j+1)%4][1]));
              if(rectangular&&stroke)kind="border";
              else if(rectangular&&fill&&Math.min(w,h)<=5&&Math.max(w,h)>=4*Math.min(w,h))kind="rule";
              else if(rectangular&&fill&&!stroke&&w>=12&&h>=12)kind="filled-rect";
            }
          }
        }
        if(kind==="unsupported-path"||!color||stroke&&lineWeight===undefined)result.complete=false;
        add({kind,bbox,...(color?{color}:{}),...(lineWeight!==undefined?{strokeWidthPt:lineWeight}:{}),...(kind==="filled-rect"?{paintIndex:i}:{})});break;
      }
      case "paintImageXObject":case "paintInlineImageXObject":{
        // Image resource metadata only: never touch image pixel buffers.
        const inline=name==="paintInlineImageXObject"?args[0] as {width?:unknown;height?:unknown}|undefined:undefined;
        const pw=inline?inline.width:args[1],ph=inline?inline.height:args[2];
        const bbox=transformedBox([0,0,1,1]);
        if(!state.known||!axisAligned(state.ctm)||!bbox||!finite(pw)||!finite(ph)||pw<=0||ph<=0||pw*ph>65536){result.complete=false;break;}
        add({kind:"image",bbox,pixelWidth:pw,pixelHeight:ph});break;
      }
      default:
        if(!name||/^(?:paint|rawFillPath|moveTo|lineTo|curveTo|rectangle|stroke|fill)/u.test(name))result.complete=false;
        break;
    }
  }
  if(stack.length)result.complete=false;
  return result;
}
