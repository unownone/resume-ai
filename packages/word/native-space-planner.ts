import {create} from "fontkit";
import {sha256} from "@noble/hashes/sha2.js";
import {bytesToHex} from "@noble/hashes/utils.js";
import type {Font} from "fontkit";
import pinned from "../fonts/pinned.json" with {type:"json"};
import bundled from "../fonts/portable-bundled.json" with {type:"json"};
import {historicalPortableFamilies} from "../fonts/historical.ts";

type VerifiedFaceIdentity={family:string;weight:400|700;italic:boolean;asset:string;sha256:string;postscriptName:string;version:string|null};
type FontIdentityRequest=Pick<VerifiedFaceIdentity,"family"|"weight"|"italic">;
const manifest:Record<string,readonly {asset:string;style:string;weight:number;sha256:string}[]>={
 ...pinned,...Object.fromEntries(Object.entries(bundled).map(([family,value])=>[family,value.faces])),
 ...Object.fromEntries(Object.entries(historicalPortableFamilies).map(([family,value])=>[family,value.faces])),
};
const bounded=(x:unknown,lo:number,hi:number):x is number=>typeof x==="number"&&Number.isFinite(x)&&x>=lo&&x<=hi;
export type VerifiedFace={identity:VerifiedFaceIdentity;font:Font};
function requestedFace(req:FontIdentityRequest){
 if(!Object.hasOwn(manifest,req.family)||![400,700].includes(req.weight)||typeof req.italic!=="boolean")return;
 return manifest[req.family].find(f=>f.weight===req.weight&&f.style===(req.italic?"italic":"normal"));
}
export function verifyNativeSpaceFace(req:FontIdentityRequest,bytes:Uint8Array):VerifiedFace|undefined{
 const pin=requestedFace(req);
 if(!pin||!bytes.length||bytes.length>2_000_000)return;
 const hash=bytesToHex(sha256(bytes));
 if(hash!==pin.sha256)return;
 try{
  const value=create(bytes);
  const internal=Object.hasOwn(historicalPortableFamilies,req.family)?historicalPortableFamilies[req.family].fontFamily:req.family;
  if(!value||!("layout" in value)||!value.postscriptName||value.familyName!==internal||
    Object.keys(value.variationAxes??{}).length||!bounded(value.unitsPerEm,16,16384))return;
  return {font:value,identity:{...req,asset:pin.asset,sha256:hash,postscriptName:value.postscriptName,version:value.version}};
 }catch{return;}
}

type NativeLexicalStyle={family:string;weight:400|700;italic:boolean;sizePt:number;trackingPt?:number;underline?:boolean;strike?:boolean;href?:string};
export type ReviewedNativeBlank={
 previousWord:string;nextWord:string;spacePt:number;
 previous:NativeLexicalStyle;blank:NativeLexicalStyle;next:NativeLexicalStyle;
};
export type NativeBlankPlan={kind:"space";text:" ";spacingTwips:number;face:VerifiedFaceIdentity}|{
 kind:"terminal-pair";prefix:string;pair:string;spacingTwips:number;face:VerifiedFaceIdentity;
};
function layout(font:Font,text:string){
 const shaped=font.layout(text,{},"latn",null,"ltr");
 if(shaped.glyphs.length!==shaped.positions.length||shaped.glyphs.some(g=>g.id===0))return;
 return shaped.glyphs.map((g,i)=>[g.id,shaped.positions[i].xAdvance,shaped.positions[i].yAdvance,shaped.positions[i].xOffset,shaped.positions[i].yOffset]);
}
function equalShape(font:Font,text:string,parts:string[]){
 const original=layout(font,text),segments=parts.map(s=>s?layout(font,s):[]);
 if(!original||segments.some(s=>!s))return false;
 return JSON.stringify(original)===JSON.stringify(segments.flat());
}
function sameTypography(a:NativeLexicalStyle,b:NativeLexicalStyle){
 return a.family===b.family&&a.weight===b.weight&&a.italic===b.italic&&a.sizePt===b.sizePt&&
   (a.trackingPt??0)===0&&(b.trackingPt??0)===0&&!a.underline&&!b.underline&&!a.strike&&!b.strike;
}
/** Diagnostic transport for an already independently verified source blank.
 * No persisted source gaps invented here. Current full adjacent words must
 * shape identically before/after the proposed run split in an exact pinned
 * font; actual native renderer must still verify each format. */
export function planReviewedNativeBlank(input:ReviewedNativeBlank,verified:VerifiedFace):NativeBlankPlan|undefined{
 const {previousWord,nextWord,spacePt,previous,blank,next}=input,{font,identity}=verified;
 if(!bounded(spacePt,1,16)||!bounded(blank.sizePt,6,60)||
    !/^[!-~]{1,80}$/u.test(previousWord)||!/^[!-~]{1,80}$/u.test(nextWord)||
    !sameTypography(previous,blank)||!sameTypography(blank,next)||
    blank.family!==identity.family||blank.weight!==identity.weight||blank.italic!==identity.italic||
    previous.href!==blank.href||blank.href!==next.href)return;
 const space=layout(font," ");if(!space||space.length!==1)return;
 const natural=space[0][1]/font.unitsPerEm*(Math.round(blank.sizePt*2)/2),twips=Math.round((spacePt-natural)*20);
 if(!twips||!bounded(twips,-40,240)||natural+twips/20<1)return;
 const full=previousWord+" "+nextWord;
 if(twips>0){
  return equalShape(font,full,[previousWord," ",nextWord])?{kind:"space",text:" ",spacingTwips:twips,face:identity}:undefined;
 }
 // LibreOffice ignores signed negative spacing on an isolated literal
 // space. Apply it to the contiguous terminal glyph+space only after the
 // exact OpenType shape proof; never modify glyph scaling or other words.
 const prefix=previousWord.slice(0,-1),pair=previousWord.slice(-1)+" ";
 return equalShape(font,full,[prefix,pair,nextWord])?{kind:"terminal-pair",prefix,pair,spacingTwips:twips,face:identity}:undefined;
}

/** Explicit unlinked physical blank, not a source-width correction. A
 * positive twip expansion cannot narrow a neighboring run or transfer the
 * blank into either hyperlink. Require matching static face/style and the
 * same OpenType shaping across the existing boundaries. */
export function planExplicitNativeSeparator(input:ReviewedNativeBlank,verified:VerifiedFace):NativeBlankPlan|undefined {
 const {previous,blank,next}=input;
 if(blank.href||blank.underline||blank.strike||
    !bounded(input.spacePt,1,16)||input.spacePt<blank.sizePt*.75)return;
 // Existing separate hyperlink boundaries can have underline paint;
 // preserve those on their original runs. Only the blank changes.
 const plain=(s:NativeLexicalStyle)=>({...s,href:undefined,underline:false});
 const result=planReviewedNativeBlank({...input,previous:plain(previous),blank:plain(blank),next:plain(next)},verified);
 return result?.kind==="space"&&result.spacingTwips>0?result:undefined;
}

/** A reviewed physical blank with no explicit ink can keep its actual link
 * membership while preserving adjacent independently colored source glyphs.
 * Negative spacing uses the exact previous terminal glyph and blank only
 * when both already belong to the same hyperlink/decoration context; it
 * never pulls an unlinked blank into a prior link or extends an underline.
 * A positive isolated blank does not change adjacent source paint. */
export function planInklessReviewedNativeBlank(input:ReviewedNativeBlank,verified:VerifiedFace):NativeBlankPlan|undefined{
 const {previous,blank,next}=input;
 if(blank.underline||blank.strike||previous.strike||next.strike)return;
 const normalize=(s:NativeLexicalStyle)=>({...s,href:undefined,underline:false});
 const plan=planReviewedNativeBlank({...input,previous:normalize(previous),blank:normalize(blank),next:normalize(next)},verified);
 if(!plan)return;
 if(plan.kind==="space")return plan;
 if(previous.href!==blank.href||previous.underline)return;
 return plan;
}

/** Translate an independently verified complete single source PDF row's
 * lexical positions. The existing source blanks remain literal whitespace;
 * only their native twip advance compensates the selected half-point font.
 * If a protected previous glyph cannot share a blank, the first following
 * unlinked undecorated glyph may share its original blank instead. All
 * source text and marks remain editable, no forced wrap or target width. */
export function planReviewedPositionedBlanks(runs:readonly import('../domain/types.ts').RichTextRun[],evidence:import('../domain/flow-layout.ts').NativeStyledBlankRow,verified:VerifiedFace):{run:import('../domain/types.ts').RichTextRun;nativeSpacing?:number}[]|undefined{
 const {font,identity}=verified,size=evidence.sizePt,nativeSize=Math.round(size*2)/2,words=evidence.words;
 const version=/^Version ([1-9][0-9]{0,2}\.[0-9]{1,6})(?:$|[ ;])/u.exec(identity.version??'')?.[1];
 if(evidence.font!==identity.family||evidence.assetSha256!==identity.sha256||evidence.version!==version||identity.weight!==400||identity.italic||!bounded(size,6,18)||nativeSize<=size||nativeSize-size>.25||runs.length!==words.length*2-1)return;
 const text=runs.map(r=>r.text).join('');if(words[0]?.start!==0||words.at(-1)?.end!==text.length||!/^[ -~]+$/u.test(text))return;
 const advance=(s:string)=>{const shaped=layout(font,s);return shaped?shaped.reduce((sum,g)=>sum+g[1],0)/font.unitsPerEm:NaN;};
 const near=(x:number,y:number,t:number)=>Number.isFinite(x)&&Number.isFinite(y)&&Math.abs(x-y)<=t;
 const lead=new Set<number>(),tail=new Set<number>(),blanks:{kind:'space'|'terminal-pair'|'leading-pair';twips:number}[]=[];
 for(const [i,w] of words.entries()){
  const word=runs[i*2],blank=runs[i*2+1],next=runs[i*2+2],nextWord=words[i+1];
  if(word.text!==text.slice(w.start,w.end)||!near(w.sourceWidthPt,advance(word.text)*size,.045)||word.bold||word.italic||word.strike||word.sizePt!==undefined||word.spacePt!==undefined)return;
  if(!blank)break;
  if(!nextWord||blank.text!==' '||!bounded(blank.spacePt,1,16)||blank.bold||blank.italic||blank.strike||blank.underline||blank.color||blank.sizePt!==undefined||!next)return;
  const target=nextWord.sourceLeftPt-w.sourceLeftPt,expectedGap=target-w.sourceWidthPt;
  if(!near(expectedGap,blank.spacePt,.035))return;
  const current=advance(word.text+' ')*nativeSize,twips=Math.round((target-current)*20),nativeNaturalSpace=advance(' ')*nativeSize;
  if(!bounded(twips,-40,240)||nativeNaturalSpace+twips/20<1||Math.abs(current+twips/20-target)>.0250001)return;
  if(twips>=0){blanks.push({kind:'space',twips});continue;}
  if(!word.underline&&word.href===blank.href){tail.add(i);blanks.push({kind:'terminal-pair',twips});}
  else if(!blank.href&&!next.href&&!next.underline&&!next.strike&&!next.bold&&!next.italic&&next.sizePt===undefined){lead.add(i+1);blanks.push({kind:'leading-pair',twips});}
  else return;
 }
 const result:{run:import('../domain/types.ts').RichTextRun;nativeSpacing?:number}[]=[];
 for(const [i] of words.entries()){
  const word=runs[i*2],blank=runs[i*2+1],next=runs[i*2+2],plan=blanks[i],start=lead.has(i)?1:0,end=word.text.length-(tail.has(i)?1:0);
  if(end<start)return;
  const middle=word.text.slice(start,end);if(middle)result.push({run:{...word,text:middle}});
  if(!plan)break;
  if(plan.kind==='space')result.push({run:blank,nativeSpacing:plan.twips});
  else if(plan.kind==='terminal-pair')result.push({run:{...word,text:word.text.slice(-1)+' ',spacePt:blank.spacePt},nativeSpacing:plan.twips});
  else result.push({run:{...next,text:' '+next.text[0],spacePt:blank.spacePt},nativeSpacing:plan.twips});
 }
 if(result.map(p=>p.run.text).join('')!==text||!equalShape(font,text,result.map(p=>p.run.text)))return;
 return result;
}
