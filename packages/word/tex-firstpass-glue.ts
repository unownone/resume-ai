import type {VerifiedFace} from "./native-space-planner.ts";
import {historicalPortableFamilies} from "../fonts/historical.ts";
import {nativeAdvanceVersion} from "./native-advance.ts";
import type {RichTextRun} from "../domain/types.ts";
export const texFirstpassModel="luaotfload-article-firstpass-v1" as const;
type ModelLine={start:number;end:number;ratio:number;gaps:number[]};
type Path={cost:number;lines:ModelLine[]};
const sfcode=(c:string)=>(({".":3000,"!":3000,"?":3000,",":1250,":":2000,";":1500,")":0,"]":0,"'":0,'"':0} as Record<string,number>)[c]??(/[A-Z]/u.test(c)?999:1000));
/** Standard article first pass only: no explicit/automatic hyphenation,
 * custom glue, discretionary breaks or target page fitting. The reviewed
 * static Luaotfload face supplies natural space, /2 stretch and /3 shrink
 * and extra sentence space. The author's parsed region supplies width. */
export function modelAdoptedTexFirstpass(text:string,sizePt:number,widthPt:number,face:VerifiedFace):{runs:RichTextRun[];lineEnds:number[];cost:number}|undefined{
 const {font,identity}=face;
 if(!historicalPortableFamilies[identity.family]||identity.weight!==400||identity.italic||!nativeAdvanceVersion(face)||
    !Number.isFinite(sizePt)||sizePt<6||sizePt>24||!Number.isFinite(widthPt)||widthPt<100||widthPt>600||
    text.length>1000||!/^[A-Za-z0-9.,:;!?()'"]+(?: [A-Za-z0-9.,:;!?()'"]+){4,79}$/u.test(text))return;
 try{
  const words=text.split(" "),space=font.glyphForCodePoint(32).advanceWidth/font.unitsPerEm*sizePt;
  if(!Number.isFinite(space)||space<sizePt*.15||space>sizePt*.65)return;
  const widths=words.map(word=>{
   if([...word].some(c=>!font.hasGlyphForCodePoint(c.codePointAt(0)!)))return NaN;
   const shaped=font.layout(word,{},"latn",null,"ltr");
   if(shaped.glyphs.some(g=>!g.id)||shaped.positions.some(p=>p.yAdvance!==0||p.yOffset!==0||!Number.isFinite(p.xAdvance)||p.xAdvance<0))return NaN;
   return shaped.positions.reduce((n,p)=>n+p.xAdvance,0)*sizePt/font.unitsPerEm;
  });
  if(widths.some(x=>!Number.isFinite(x)||x<=0))return;
  const glues=words.map(word=>{let factor=1000;for(const c of word){const next=sfcode(c);if(!next)continue;factor=next>1000&&factor<1000?1000:next;}
   return {natural:space+(factor>=2000?space/3:0),stretch:space/2*factor/1000,shrink:space/3*1000/factor};});
  function solve(width:number){
   const states:Path[][][]=Array.from({length:words.length+1},()=>[[],[],[],[]]);states[0][1].push({cost:0,lines:[]});
   for(let i=0;i<words.length;i++){
    if(states[i].every(x=>!x.length))continue;let natural=0,stretch=0,shrink=0;
    for(let j=i;j<words.length;j++){
     if(j>i){const q=glues[j-1];natural+=q.natural;stretch+=q.stretch;shrink+=q.shrink;}
     natural+=widths[j];const last=j===words.length-1,delta=width-natural;
     if(delta<0&&-delta>shrink)break;
     if(!last&&j===i)continue;
     const ratio=last&&delta>=0?0:delta>=0?delta/stretch:delta/shrink;
     if(!Number.isFinite(ratio)||Math.abs(ratio)>1)continue;
     const badness=Math.round(100*Math.abs(ratio)**3);if(badness>100)continue;
     const fitness=ratio<0&&badness>12?0:ratio>=0&&badness>12?badness>=100?3:2:1;
     const line={start:i,end:j+1,ratio,gaps:glues.slice(i,j).map(g=>g.natural+ratio*(ratio>=0?g.stretch:g.shrink))};
     for(let f=0;f<4;f++)for(const previous of states[i][f]){
      const candidate={cost:previous.cost+(10+badness)**2+(Math.abs(f-fitness)>1?10000:0),lines:[...previous.lines,line]};
      const dest=states[j+1][fitness];dest.push(candidate);dest.sort((a,b)=>a.cost-b.cost);dest.splice(2);
     }
    }
   }
   const end=states.at(-1)!.flat().sort((a,b)=>a.cost-b.cost),best=end[0];
   return best&&(!end[1]||end[1].cost-best.cost>100)?best:undefined;
  }
  const best=solve(widthPt);if(!best||best.lines.length<2||best.lines.length>6||best.lines.at(-1)!.ratio!==0||!best.lines.some(l=>l.ratio<-.1))return;
  const lineEnds=best.lines.map(l=>l.end);
  // Reject near-boundary alternatives including physically rounded source
  // dimensions/advances. Do not adopt any ambiguous first-pass result.
  for(const delta of [-.1,.1]){const alternate=solve(widthPt+delta);if(!alternate||JSON.stringify(alternate.lines.map(l=>l.end))!==JSON.stringify(lineEnds))return;}
  const runs:RichTextRun[]=[];
  for(const [i,line] of best.lines.entries()){
   // The last line's natural fill is ordinary editable whitespace. Only
   // complete, independently computed compressed interior gaps are carried.
   for(let j=line.start;j<line.end;j++){
    runs.push({text:words[j]});
    if(j<line.end-1){const gap=line.gaps[j-line.start];if(line.ratio<-.1){
      if(!Number.isFinite(gap)||gap<1||gap>16||gap>=space-.025)return;
      runs.push({text:" ",spacePt:Math.round(gap*10000)/10000});
    }else runs.push({text:" "});}
   }
   if(i<best.lines.length-1)runs.push({text:" "});
  }
  if(runs.length>150||runs.map(r=>r.text).join("")!==text)return;
  return {runs,lineEnds,cost:best.cost};
 }catch{return;}
}
