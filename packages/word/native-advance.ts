import {verifyNativeSpaceFace,type VerifiedFace} from "./native-space-planner.ts";
import type {NativeAdvanceRow,NativeSourceTitleAdvanceRow} from "../domain/flow-layout.ts";
import pinned from "../fonts/pinned.json" with {type:"json"};
import portable from "../fonts/portable-bundled.json" with {type:"json"};
import {historicalPortableFamilies} from "../fonts/historical.ts";
type Face={family:string;weight:400|700;italic:boolean};
const assets:Record<string,readonly {asset:string;sha256:string;weight:number;style:string}[]>={...pinned,...Object.fromEntries(Object.entries(portable).map(([k,v])=>[k,v.faces])),...Object.fromEntries(Object.entries(historicalPortableFamilies).map(([k,v])=>[k,v.faces]))};
export function nativeAdvanceFaceAsset(face:Face){
 if(!Object.hasOwn(assets,face.family))return;
 const matches=assets[face.family].filter(f=>f.weight===face.weight&&f.style===(face.italic?"italic":"normal"));
 return matches.length===1?matches[0]:undefined;
}
export async function loadNativeAdvanceFace(face:Face,fetcher:(asset:string,init?:RequestInit)=>Promise<Response>=fetch):Promise<VerifiedFace|undefined>{
 const asset=nativeAdvanceFaceAsset(face);if(!asset)return;
 try{
  const response=await fetcher(asset.asset,{signal:AbortSignal.timeout(10000)});if(!response.ok||!response.body)return;
  const length=response.headers.get("content-length");if(length!==null&&(!/^\d+$/u.test(length)||Number(length)>2_000_000))return;
  const reader=response.body.getReader(),chunks:Uint8Array[]=[];let total=0;
  try{for(;;){const item=await reader.read();if(item.done)break;total+=item.value.length;if(total>2_000_000)return;chunks.push(item.value);}}finally{await reader.cancel().catch(()=>{});}
  const bytes=new Uint8Array(total);let p=0;for(const chunk of chunks){bytes.set(chunk,p);p+=chunk.length;}
  return verifyNativeSpaceFace(face,bytes);
 }catch{return;}
}
type Fragment={start:number;end:number;spacingTwips:-1};
const near=(x:number,y:number,t:number)=>Number.isFinite(x)&&Number.isFinite(y)&&Math.abs(x-y)<=t;
export function nativeAdvanceVersion(face:VerifiedFace){
 return /^Version ([1-9][0-9]{0,2}\.[0-9]{1,6})(?:$|[ ;])/u.exec(face.identity.version??"")?.[1];
}
export function corroborateNativeAdvanceGlyphs(face:VerifiedFace,text:string,widths:readonly {unicode:string;widthEm:number}[]):boolean{
 const used=[...new Set([...text].filter(c=>/\S/u.test(c)))];
 if(used.length<8||widths.length>256||used.some(c=>!face.font.hasGlyphForCodePoint(c.codePointAt(0)!)))return false;
 return used.every(c=>{const matches=widths.filter(w=>w.unicode===c);return matches.length===1&&near(matches[0].widthEm,face.font.glyphForCodePoint(c.codePointAt(0)!).advanceWidth/face.font.unitsPerEm,.002);});
}
/** Independent natural advance risk: a plain source-size whole-word
 * prefix fits the literal authored width with spare room, whereas the
 * receiving legal half-point size cannot. This is not a line-break plan:
 * only choose whether ordinary natural glyph-rounding compensation is
 * warranted, and do not split on source or receiving page positions. */
export function adoptedNaturalBulletCrossesWidth(text:string,sizePt:number,widthPt:number,face:VerifiedFace):boolean{
 if(!/^[A-Za-z0-9]+(?: [A-Za-z0-9]+){4,79}[.]?$/u.test(text)||!Number.isFinite(widthPt)||widthPt<100||widthPt>600||
    !Number.isFinite(sizePt)||sizePt<6||sizePt>24||face.identity.weight!==400||face.identity.italic)return false;
 const native=Math.round(sizePt*2)/2;if(native<=sizePt)return false;
 const shape=(value:string)=>{const r=face.font.layout(value,{},"latn",null,"ltr");if(r.glyphs.some(g=>!g.id)||r.positions.some(p=>p.yAdvance!==0||p.yOffset!==0||!Number.isFinite(p.xAdvance)))return NaN;return r.positions.reduce((a,p)=>a+p.xAdvance,0)/face.font.unitsPerEm;};
 const words=text.split(" ");let start=0,changed=false;
 while(start<words.length){
  let end=start+1;for(;end<=words.length;end++){const width=shape(words.slice(start,end).join(" "))*sizePt;if(!Number.isFinite(width))return false;if(width>widthPt)break;}
  end--;if(end<=start)return false;
  const em=shape(words.slice(start,end).join(" "));if(!Number.isFinite(em))return false;
  // Require stable source width, independently predicted half-point
  // crossing, and positive margin on both sides; no source wrap target.
  if(widthPt-em*sizePt>=.1&&em*native-widthPt>=.1)changed=true;
  start=end;
 }
 return changed;
}

/** Conservative natural-flow control for non-crossing authored lists. The
 * three independently shaped natural line memberships must agree before we
 * transport any legal half-point compensation. Geometry is a rejection
 * guard only; it never determines a fragment or an artificial line break.
 * Full-row equivalence and the exact per-token advances remain separately
 * proven by planNativeAdvanceFragments. */
export function adoptedNaturalBulletStableWidth(text:string,sizePt:number,widthPt:number,face:VerifiedFace,fragments:readonly Fragment[]):boolean{
 if(!/^(?:[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*,? ){4,79}[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*[.]?$/u.test(text)||!Number.isFinite(widthPt)||widthPt<100||widthPt>600||
    !Number.isFinite(sizePt)||sizePt<6||sizePt>24||face.identity.weight!==400||face.identity.italic||!fragments.length)return false;
 const native=Math.round(sizePt*2)/2;if(native<=sizePt)return false;
 const shape=(value:string)=>{const r=face.font.layout(value,{},"latn",null,"ltr");if(r.glyphs.some(g=>!g.id)||r.positions.some(p=>p.yAdvance!==0||p.yOffset!==0||!Number.isFinite(p.xAdvance)))return NaN;return r.positions.reduce((a,p)=>a+p.xAdvance,0)/face.font.unitsPerEm;};
 // Reject malformed fragment geometry and any partial-word clipping. These
 // are exact precomputed shaped fragments, never selected using the width.
 let last=0;
 for(const f of fragments){
  if(!Number.isInteger(f.start)||!Number.isInteger(f.end)||f.start<last||f.end<=f.start||f.end>text.length||f.spacingTwips!==-1||!/^\w{2,6}$/u.test(text.slice(f.start,f.end)))return false;
  last=f.end;
 }
 const words=[...text.matchAll(/[^ ]+/gu)].map(m=>({start:m.index!,end:m.index!+m[0].length}));
 const hyphenParts=words.flatMap(word=>{
  const parts:{start:number;end:number}[]=[];let start=word.start;
  for(let i=word.start;i<word.end;i++)if(text[i]==="-"){parts.push({start,end:i+1});start=i+1;}
  parts.push({start,end:word.end});return parts;
 });
 // A literal internal hyphen may be a legal native break. Require identical
 // memberships under BOTH the whole-word and literal-hyphen break inventories.
 // Never choose a split at the hyphen or impose a source/native line position.
 const membership=(parts:readonly {start:number;end:number}[],scale:number,compensated:boolean):number[]|undefined=>{
  let start=0;const breaks:number[]=[];
  while(start<parts.length){
   let end=start+1;
   for(;end<=parts.length;end++){
    const a=parts[start].start,b=parts[end-1].end;
    const width=shape(text.slice(a,b))*scale-(compensated?fragments.filter(f=>f.start>=a&&f.end<=b).reduce((sum,f)=>sum+(f.end-f.start)/20,0):0);
    if(!Number.isFinite(width)||Math.abs(width-widthPt)<.2)return;
    if(width>widthPt)break;
   }
   end--;if(end<=start)return;
   breaks.push(parts[end-1].end);start=end;
  }
  return breaks;
 };
 const memberships=[membership(words,sizePt,false),membership(words,native,false),membership(words,native,true),
  membership(hyphenParts,sizePt,false),membership(hyphenParts,native,false),membership(hyphenParts,native,true)];
 return memberships.every(m=>m!==undefined&&JSON.stringify(m)===JSON.stringify(memberships[0]));
}

/** Native rounding compensation. Use only a natural token with independently
 * measured PDF lexical advances or explicitly reviewed adopted-font natural
 * advances, both matching exact static OpenType shaping at the reviewed size. One
 * contiguous 2–6 glyph fragment of legal one-twip spacing minimizes the
 * unavoidable positive half-point quantization, never a target-page width.
 * The entire row's glyph IDs, advances and offsets must survive the split. */
export function planNativeAdvanceFragments(text:string,row:NativeAdvanceRow,face:VerifiedFace,explicit:ReadonlyMap<number,number>=new Map(),ordinaryGlyphsOnly=false):{fragments:Fragment[];parts:{text:string;spacingTwips?:number}[]}|undefined{
 const {identity,font}=face,version=nativeAdvanceVersion(face);
 if(row.font!==identity.family||row.weight!==identity.weight||row.italic!==identity.italic||row.assetSha256!==identity.sha256||
 row.version!==version||text!==text.trim()||text.length>2000||!/^[ -~]+$/u.test(text))return;
 const nativeSize=Math.round(row.sizePt*2)/2;if(nativeSize<=row.sizePt||nativeSize-row.sizePt>.25)return;
 const cache=new Map<string,number[][]>();
 const shape=(s:string)=>{if(cache.has(s))return cache.get(s)!;if(!s)return [];const r=font.layout(s,{},"latn",null,"ltr");
  if(r.glyphs.some(g=>!g.id)||r.positions.some(p=>p.yAdvance!==0||p.yOffset!==0))return;
  const value=r.glyphs.map((g,i)=>[g.id,r.positions[i].xAdvance,r.positions[i].xOffset,r.positions[i].yOffset]);cache.set(s,value);return value;};
 const adv=(s:string)=>shape(s)?.reduce((n,g)=>n+g[1],0)!/font.unitsPerEm;
 const equal=(s:string,parts:string[])=>{const original=shape(s),split=parts.map(shape);return !!original&&split.every(Boolean)&&JSON.stringify(original)===JSON.stringify(split.flat());};
 const fragments:Fragment[]=[],positive=new Map<number,number>();let cursor=0;const complete:string[]=[];
 for(const token of row.tokens){
  const {start,end,sourceWidthPt,sourceAdvancePt}=token,word=text.slice(start,end-1),value=text.slice(start,end);
  if(start<cursor||end<=start+1||end>=text.length||value.at(-1)!==" "||!/^[!-~]+$/u.test(word)||start>0&&text[start-1]!==" "||text[end]===" ")return;
  if(start>cursor){const gap=text.slice(cursor,start);if(gap.endsWith(" ")&&gap.length>1)complete.push(gap.slice(0,-1)," ");else complete.push(gap);}cursor=end;
  const sourceWord=adv(word)*row.sizePt,sourceNatural=adv(value)*row.sizePt,nativeNatural=adv(value)*nativeSize;
  const blank=explicit.get(end-1);
  if(blank!==undefined){
   const spacing=Math.round((sourceAdvancePt-nativeNatural)*20);
   if(!near(sourceWidthPt,sourceWord,.045)||!near(sourceAdvancePt-sourceWidthPt,blank,.035)||
      !Number.isFinite(spacing)||spacing<=0||spacing>40||!equal(value,[word," "]))return;
   complete.push(word," ");positive.set(end-1,spacing);continue;
  }
  if(!near(sourceWidthPt,sourceWord,.045)||!near(sourceAdvancePt,sourceNatural,.035)){complete.push(value);continue;}
  const desired=nativeNatural-sourceAdvancePt,roundoff=nativeNatural-sourceNatural;
  if(desired<.075||desired>Math.min(.4,roundoff+.05)){complete.push(value);continue;}
  const target=Math.round(desired*20);let best:{start:number;end:number;score:number;parts:string[]}|undefined;
  for(let len=2;len<=Math.min(6,word.length);len++){
   if(Math.abs(len-target)>1)continue;
   for(let offset=0;offset+len<=word.length;offset++){
    // Adopted literal list compensation must never place a spacing run
    // through punctuation, including a potential native hyphen break.
    // Try another equally shape-verified ordinary glyph fragment, or
    // retain that token's original native advances if none qualifies.
    if((row.adoptedListWidthPt!==undefined||ordinaryGlyphsOnly)&&!/^[A-Za-z0-9]{2,6}$/u.test(value.slice(offset,offset+len)))continue;
    const parts=[value.slice(0,offset),value.slice(offset,offset+len),value.slice(offset+len)].filter(Boolean);
    if(!equal(value,parts)||shape(parts.find(p=>p===value.slice(offset,offset+len))??"")?.length!==len)continue;
    const score=Math.abs(len-target)*10+Math.abs(offset+len/2-word.length/2);
    if(!best||score<best.score)best={start:start+offset,end:start+offset+len,score,parts};
   }
  }
  if(!best){complete.push(value);continue;}
  complete.push(...best.parts);fragments.push({start:best.start,end:best.end,spacingTwips:-1});
 }
 if(cursor<text.length)complete.push(text.slice(cursor));
 if(!fragments.length&&!positive.size||positive.size!==explicit.size||!equal(text,complete))return;
 let position=0;const parts=complete.map(part=>{const start=position;position+=part.length;const fragment=fragments.find(f=>f.start===start&&f.end===position);const spacing=positive.get(start);return {text:part,...(spacing!==undefined?{spacingTwips:spacing}:fragment?{spacingTwips:fragment.spacingTwips}:{})};});
 return {fragments,parts};
}

/** Exact source one-line bold title lexical intervals. Only ordinary
 * source word spacing and native half-point quantization are corrected;
 * the final glyph stays natural, and native right cells remain distinct. */
export function planNativeSourceTitleAdvance(text:string,row:NativeSourceTitleAdvanceRow,face:VerifiedFace,availableWidthPt:number,adopted=false):{text:string;nativeSpacing?:number}[]|undefined{
 const {font,identity}=face,size=row.sizePt,native=Math.round(size*2)/2,title=text.trimEnd();
 if(identity.family!==row.font||identity.weight!==700||identity.italic||identity.sha256!==row.assetSha256||nativeAdvanceVersion(face)!==row.version||
    !Number.isFinite(availableWidthPt)||availableWidthPt<100||native<=size||native-size>.25||title.length>200)return;
 if(text!==title&&text!==title+" "||!/^[!-~\u2014]+(?: [!-~\u2014]+){1,24}$/u.test(title))return;
 const shape=(s:string)=>{const r=font.layout(s,{},"latn",null,"ltr");if(r.glyphs.some(g=>!g.id)||r.positions.some(p=>p.yAdvance!==0||p.yOffset!==0))return;return r.glyphs.map((g,i)=>[g.id,r.positions[i].xAdvance,r.positions[i].yAdvance,r.positions[i].xOffset,r.positions[i].yOffset]);};
 const width=(s:string,sz:number)=>shape(s)?.reduce((n,g)=>n+g[1],0)!*sz/font.unitsPerEm;
 // One physical title row with ample untouched space. Correction only
 // narrows natural native intervals and never adjusts the tab or right cell.
 if(!Number.isFinite(width(title,native))||width(title,native)>availableWidthPt*.65)return;
 const tolerance=adopted?1e-7:.045;
 const out:{text:string;nativeSpacing?:number}[]=[];let cursor=0,changed=false;
 for(const token of row.tokens){
  if(token.start!==cursor||token.end<=cursor+1||token.end>=title.length||title[token.end-1]!==" ")return;
  const word=title.slice(cursor,token.end-1);if(!/^[!-~\u2014]+$/u.test(word)||!near(width(word,size),token.sourceWidthPt,tolerance)||
    !near(width(word+" ",size),token.sourceAdvancePt,tolerance))return;
  const twips=Math.round((token.sourceAdvancePt-width(word+" ",native))*20);
  if(twips>0||twips<-8||Math.abs(width(word+" ",native)+twips/20-token.sourceAdvancePt)>.025001)return;
  if(twips){if(word.length>1)out.push({text:word.slice(0,-1)});out.push({text:word.slice(-1)+" ",nativeSpacing:twips});changed=true;}
  else out.push({text:word+" "});
  cursor=token.end;
 }
 const tail=title.slice(cursor);if(!tail||tail.includes(" ")||!near(width(tail,size),row.tailWidthPt,tolerance)||!changed)return;
 out.push({text:tail});if(text.length>title.length)out.push({text:" "});
 const before=shape(text),after=out.map(p=>shape(p.text));
 return before&&after.every(Boolean)&&JSON.stringify(before)===JSON.stringify(after.flat())?out:undefined;
}
