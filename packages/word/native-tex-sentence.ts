import type {NativeAdvanceRow} from "../domain/flow-layout.ts";
import type {VerifiedFace} from "./native-space-planner.ts";
import {planNativeAdvanceFragments} from "./native-advance.ts";

type AdvancePlan=NonNullable<ReturnType<typeof planNativeAdvanceFragments>>;
const near=(a:number,b:number,t:number)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=t;

/** The independently certified authored sentence gap is passed only to a
 * temporary native lexical plan. Retain every other ordinary adopted
 * rounding fragment and refuse any change to natural wrapping. */
export function planNativeTexSentenceAdvance(text:string,row:NativeAdvanceRow,face:VerifiedFace,sourceWidthPt:number,nativeWidthPt:number,offsets:ReadonlyMap<number,number>):AdvancePlan|undefined{
 if(row.adoptedListWidthPt!==undefined||row.weight!==400||row.italic||!Number.isFinite(sourceWidthPt)||sourceWidthPt<100||sourceWidthPt>600||
    !near(sourceWidthPt,nativeWidthPt,.15)||offsets.size<1||offsets.size>4||text!==text.trim()||!/^[ -~]+$/u.test(text))return;
 const size=row.sizePt,nativeSize=Math.round(size*2)/2,font=face.font,cache=new Map<string,number>();
 const width=(s:string)=>{
  if(cache.has(s))return cache.get(s)!;
  const r=font.layout(s,{},"latn",null,"ltr");
  const value=r.glyphs.some(g=>!g.id)||r.positions.some(p=>p.yAdvance!==0||p.yOffset!==0||!Number.isFinite(p.xAdvance))?NaN:r.positions.reduce((sum,p)=>sum+p.xAdvance,0)/font.unitsPerEm;
  cache.set(s,value);return value;
 };
 const natural=width(" ")*size;
 if(!Number.isFinite(natural)||natural<size*.15||natural>size*.65)return;
 const tokens=row.tokens.map(t=>({...t}));
 for(const [offset,gap] of offsets){
  const t=tokens.find(t=>t.end===offset+1);
  if(!Number.isInteger(offset)||!t||offset<1||text[offset]!==" "||!/[.!?]$/u.test(text.slice(0,offset))||!/[A-Z]/u.test(text[offset+1]??"")||
     !Number.isFinite(gap)||gap<natural+.25||gap>natural+size*.15||!near(t.sourceAdvancePt-t.sourceWidthPt,natural,.035))return;
  t.sourceAdvancePt=t.sourceWidthPt+gap;
 }
 const ordinary=planNativeAdvanceFragments(text,row,face),candidate=planNativeAdvanceFragments(text,{...row,tokens},face,offsets);
 if(!ordinary||!candidate)return;
 type Part={start:number;end:number;spacing:number};
 const parts=(p:AdvancePlan):Part[]=>{
  let start=0;return p.parts.map(r=>{const end=start+r.text.length,part={start,end,spacing:r.spacingTwips??0};start=end;return part;});
 };
 const before=parts(ordinary),after=parts(candidate);
 if(after.filter(p=>p.spacing>0).length!==offsets.size||after.some(p=>p.spacing>0&&(p.end-p.start!==1||!offsets.has(p.start))))return;
 const words=[...text.matchAll(/[^ ]+/gu)].map(m=>({start:m.index!,end:m.index!+m[0].length}));
 const hyphens=words.flatMap(word=>{
  const out:{start:number;end:number}[]=[];let start=word.start;
  for(let i=start;i<word.end-1;i++)if(text[i]==="-"){out.push({start,end:i+1});start=i+1;}
  out.push({start,end:word.end});return out;
 });
 // Compare both whole-word and literal-hyphen natural break inventories at
 // independently reviewed physical source width and the actual Word width.
 // Never alter a paragraph whose break is close enough to be ambiguous.
 const membership=(units:typeof words,scale:number,available:number,spacing:Part[],sentences:boolean):number[]|undefined=>{
  let start=0;const ends:number[]=[];
  while(start<units.length){
   let end=start;
   for(;end<units.length;end++){
    const a=units[start].start,b=units[end].end;
    const correction=spacing.reduce((sum,p)=>sum+Math.max(0,Math.min(b,p.end)-Math.max(a,p.start))*p.spacing/20,0);
    const sentence=sentences?[...offsets].filter(([x])=>x>=a&&x<b).reduce((sum,[,gap])=>sum+gap-natural,0):0;
    const measure=width(text.slice(a,b))*scale+correction+sentence;
    if(!Number.isFinite(measure)||Math.abs(measure-available)<.2)return;
    if(measure>available)break;
   }
   if(end===start)return;
   const boundary=units[end-1].end;
   if(spacing.some(p=>p.spacing!==0&&p.start<boundary&&p.end>boundary))return;
   ends.push(boundary);start=end;
  }
  return ends;
 };
 const models=[words,hyphens].flatMap(units=>[
  membership(units,size,sourceWidthPt,[],false),membership(units,size,sourceWidthPt,[],true),
  membership(units,nativeSize,nativeWidthPt,before,false),membership(units,nativeSize,nativeWidthPt,after,false)
 ]);
 if(models.some(m=>!m||JSON.stringify(m)!==JSON.stringify(models[0])))return;
 return candidate;
}
