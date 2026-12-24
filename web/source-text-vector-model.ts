import type {MeasuredJoinedWordLines} from "./pdf-joined-blank-review.ts";
export type SourceTextVector={width:number;height:number;text:string;words:{text:string;start:number;end:number;x:number;y:number;width:number}[]};
const px=96/72;
export function sourceTextVector(text:string,measured:MeasuredJoinedWordLines,metric:{baseline:number;lastBaseline?:number;lineCount?:number},bounds:{left:number;top:number;width:number;height:number},paper:{left:number;top:number},lineEnds:readonly number[]):SourceTextVector|undefined{
 if(measured.text!==text||!measured.lines.length||measured.lines.length>2||lineEnds.length!==measured.lines.length||metric.lineCount!==measured.lines.length||
    !Number.isFinite(metric.baseline)||!Number.isFinite(metric.lastBaseline)||!Number.isFinite(bounds.width)||!Number.isFinite(bounds.height)||bounds.width<=0||bounds.height<=0)return;
 const x0=bounds.left-paper.left,y0=bounds.top-paper.top,baseline=metric.baseline*px-y0,pitch=measured.lines.length===2?(metric.lastBaseline!-metric.baseline)*px:0;
 if(!(baseline>0&&baseline<bounds.height)||measured.lines.length===2&&!(pitch>0&&baseline+pitch<bounds.height))return;
 const words:SourceTextVector["words"]=[];let cursor=0;
 for(const [i,line] of measured.lines.entries()){
  if(line.end!==lineEnds[i])return;
  for(const w of line.words){
   if(w.start<cursor||text.slice(w.start,w.end)!==w.text||!w.text||/\s/u.test(w.text)||!/^[ ]*$/u.test(text.slice(cursor,w.start)))return;
   const x=w.leftPt*px-x0,y=baseline+i*pitch,width=(w.rightPt-w.leftPt)*px;
   if(!Number.isFinite(x)||x<-.02||!Number.isFinite(width)||width<=0||x+width>bounds.width+.2)return;
   words.push({text:w.text,start:w.start,end:w.end,x,y,width});cursor=w.end;
  }
 }
 if(!words.length||cursor!==text.length)return;
 return {width:bounds.width,height:bounds.height,text,words};
}
