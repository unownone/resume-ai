import type {PdfFontEvidence} from "./pdf-font-review.ts";
const close=(a:number,b:number,t=.025)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=t;
const median=(x:number[])=>[...x].sort((a,b)=>a-b)[Math.floor(x.length/2)];
const text=(r:PdfFontEvidence["evidence"]["rows"][number])=>r.runs.map(r=>r.text).join("");
/** A mixed terminal source row can be part of the immediately preceding
 * full-width justified paragraph. Every earlier lexical blank must be
 * independently measured (glyph advance or exact adjacent paint gap).
 * Repeated both-edge alignment and a concentrated change from the actual
 * ordinary terminal-body blanks must agree. This is not page-fit inference. */
export function proveNativeFullContinuation(source:PdfFontEvidence,ids:readonly string[],terminalId:string,pageNumber:number,faceName:string,size:number):boolean{
 if(ids.length<3||ids.length>4||new Set([...ids,terminalId]).size!==ids.length+1||!Number.isFinite(size)||size<6||size>24)return false;
 const page=source.pages.find(p=>p.page===pageNumber&&!p.rotation),visual=source.visualEvidence;
 if(!page||!visual)return false;
 const geometry=ids.map(id=>page.rows.find(r=>r.sourceId===id)),terminal=page.rows.find(r=>r.sourceId===terminalId),first=geometry[0];
 if(!first||!terminal||geometry.some(g=>!g||g.measuredSizePt!==size||!close(g.bbox[0],first.bbox[0],.1)||!close(g.bbox[2],first.bbox[2],.1))||
    !close(terminal.bbox[0],first.bbox[0],.1)||first.bbox[2]-terminal.bbox[2]<1.5*size||first.bbox[2]-first.bbox[0]<15*size)return false;
 const terminalRow=source.evidence.rows.find(r=>r.sourceId===terminalId&&r.page===pageNumber),terminalSpans=visual.rows[terminalId];
 if(!terminalRow||!terminalSpans?.length)return false;
 const rawTerminal=text(terminalRow),ordinary:number[]=[];
 for(const span of terminalSpans){
  if(span.faceName!==faceName||span.sizePt!==size)continue;
  if(rawTerminal.slice(span.start,span.end)!==span.text||!close(span.bbox[3],terminal.bbox[3],.025))return false;
  for(const gap of span.wordAdvances??[]){
   if(!Number.isInteger(gap.offset)||gap.offset<=span.start||gap.offset>=span.end-1||rawTerminal[gap.offset]!==" "||
      !/\S/u.test(rawTerminal[gap.offset-1])||!/\S/u.test(rawTerminal[gap.offset+1])||!Number.isFinite(gap.em)||gap.em<.15||gap.em>.65)return false;
   ordinary.push(gap.em);
  }
 }
 if(ordinary.length<4||Math.max(...ordinary)-Math.min(...ordinary)>.01)return false;
 const normal=median(ordinary);
 return ids.every((id,i)=>{
  const row=source.evidence.rows.find(r=>r.sourceId===id&&r.page===pageNumber),g=geometry[i]!,spans=visual.rows[id],words=visual.lexicalWords?.[id];
  if(!row||row.runs.some(r=>r.link)||!spans?.length||!words?.length||source.observedFaceNames?.[id]!==faceName)return false;
  const raw=text(row),tokens=[...raw.matchAll(/\S+/gu)],gaps:number[]=[];
  if(raw!==raw.trim()||/[\t\r\n]| {2,}/u.test(raw)||tokens.length!==words.length||words.length<5||words.length>50)return false;
  for(let j=0;j<words.length;j++){
   const word=words[j],token=tokens[j];
   if(word.faceName!==faceName||word.sizePt!==size||word.start!==token.index||word.end!==token.index+token[0].length||word.text!==token[0]||
      !close(word.rightPt-word.leftPt,word.widthPt,.0002)||word.widthPt<=0)return false;
   const span=spans.filter(s=>s.paintIndex===word.paintIndex&&s.faceName===faceName&&s.sizePt===size&&s.start<=word.start&&s.end>=word.end);
   if(span.length!==1||!close(span[0].bbox[3],g.bbox[3],.025)||raw.slice(span[0].start,span[0].end)!==span[0].text||
      word.leftPt<span[0].bbox[0]-.025||word.rightPt>span[0].bbox[2]+.5)return false;
   if(!j&&!close(word.leftPt,g.bbox[0],.025)||j===words.length-1&&!close(word.rightPt,g.bbox[2],.1))return false;
   if(j===words.length-1)continue;
   const next=words[j+1],width=next.leftPt-word.rightPt,em=width/size;
   if(next.start!==word.end+1||raw[word.end]!==" "||!Number.isFinite(em)||em<.15||em>1.5)return false;
   const adjacent=spans.filter(s=>s.paintIndex===next.paintIndex&&s.start<=next.start&&s.end>=next.end&&s.faceName===faceName&&s.sizePt===size);
   if(adjacent.length!==1)return false;
   if(adjacent[0]===span[0]){
    const candidates=span[0].wordAdvances?.filter(w=>w.offset===word.end)??[];
    if(candidates.length!==1||!close(candidates[0].em*size,width))return false;
   }else{
    // A single TJ command may contain a source sentence gap between
    // distinct verified spans. Each span and its absolute x is still
    // independently observed; do not assume paint index implies one span.
    if(span[0].end!==word.end||adjacent[0].start!==next.start||!close(adjacent[0].bbox[0]-span[0].bbox[2],width))return false;
   }
   gaps.push(em);
  }
  const middle=median(gaps),required=Math.ceil(gaps.length*.7);
  return middle-normal>=.04&&gaps.filter(x=>x-normal>=.025).length>=required&&gaps.filter(x=>Math.abs(x-middle)<=.025).length>=required;
 });
}
