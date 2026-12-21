import type { PdfEvidence } from "./pdf-import-evidence.ts";

type Binding={sourceId:string;blockId:string;page?:number};
type RoleSuggestion={sourceId:string;blockId:string;role:"header"|"section";basis:"local-size-and-layout"};
type Result={suggestions:RoleSuggestion[]; reason?:"complex-layout"|"incomplete-geometry"|"no-typographic-hierarchy"};

// Conservative advisory proof only: do not rewrite source rows or turn guesses into saved title/section nodes.
export function suggestPdfRoles(source:PdfEvidence, bindings:readonly Binding[]):Result {
  if(source.pages.length!==1 || source.pages[0].rotation!==0 || source.warnings.some(({code})=>
    code==="rotated_text_order_unverified" || code==="multi_column_reading_order_requires_review"))
    return {suggestions:[],reason:"complex-layout"};
  const page=source.pages[0], raw=source.evidence.rows;
  if(page.rows.length<8 || page.rows.length!==raw.length || !Number.isFinite(page.widthPt) ||
      !Number.isFinite(page.heightPt) || page.widthPt<=0 || page.heightPt<=0)
    return {suggestions:[],reason:"incomplete-geometry"};
  const records: Array<{row:PdfEvidence["evidence"]["rows"][number];size:number;x:number;top:number;base:number;text:string}>=[];
  for(let i=0;i<raw.length;i++){
    const row=raw[i],geometry=page.rows[i],size=geometry.measuredSizePt;
    const [x,top,right,base]=geometry.bbox;
    if(row.page!==page.page || row.sourceId!==geometry.sourceId || size===undefined || !Number.isFinite(size) ||
        size<6 || size>60 || ![x,top,right,base].every(Number.isFinite) ||
        x<0 || top<0 || right>page.widthPt || base>page.heightPt || right<=x || base<=top ||
        (records.length>0 && base<=records.at(-1)!.base+1))
      return {suggestions:[],reason:"incomplete-geometry"};
    records.push({row,size,x,top,base,text:row.runs.map(run=>run.text).join("").trim()});
  }
  const left=records[0].x;
  if(!records.every(record=>Math.abs(record.x-left)<=3))
    return {suggestions:[],reason:"complex-layout"};
  const bucket=(size:number)=>Math.round(size*2)/2;
  const tally=new Map<number,number>();
  for(const {size} of records)tally.set(bucket(size),(tally.get(bucket(size))??0)+1);
  const ordered=[...tally].sort((a,b)=>b[1]-a[1]);
  const [body,frequency]=ordered[0];
  if(frequency<5 || frequency<=records.length/2) return {suggestions:[],reason:"no-typographic-hierarchy"};
  const steps=records.slice(1).flatMap((current,index)=>{
    const previous=records[index],step=current.base-previous.base;
    return bucket(current.size)===body&&bucket(previous.size)===body&&step>=body*.85&&step<=body*2 ? [step] : [];
  }).sort((a,b)=>a-b);
  if(steps.length<2) return {suggestions:[],reason:"no-typographic-hierarchy"};
  const step=steps[Math.floor(steps.length/2)];
  // Label-like text alone is never evidence. Exclude link labels, numerals/dates, and prose punctuation.
  const label=(record:typeof records[number])=>record.text.length<=65 &&
    /^[\p{L}\p{M}][\p{L}\p{M} &’'\-]*$/u.test(record.text) && !record.row.runs.some(run=>run.link);
  const first=records[0];
  const header=first.top<=Math.min(112,page.heightPt*.14) && first.size>=body*1.45 &&
    records.slice(1).every(r=>r.size<first.size*.88) && label(first);
  const sections=records.flatMap((r,i)=>(i>1||i===1&&header) && i<records.length-1 &&
    r.size>=body*1.15&&r.size<=body*1.4&&r.base-records[i-1].base>=step*1.25 &&
    records[i+1].base-r.base<=step*1.75&&bucket(records[i+1].size)===body&&label(r) ? [r] : []);
  const distinct=new Set(sections.map(r=>bucket(r.size)));
  const candidates=[...(header ? [{record:first,role:"header" as const}] : []),
    ...(sections.length>=2&&distinct.size===1 ? sections.map(record=>({record,role:"section" as const})) : [])];
  const suggestions=candidates.flatMap(({record,role})=>{
    const sourceId=record.row.sourceId;
    const matches=bindings.filter(x=>x.sourceId===sourceId);
    if(matches.length!==1 || matches[0].page!==page.page || !matches[0].blockId ||
        bindings.filter(x=>x.blockId===matches[0].blockId).length!==1) return [];
    return [{sourceId,blockId:matches[0].blockId,role,basis:"local-size-and-layout" as const}];
  });
  return suggestions.length ? {suggestions} : {suggestions,reason:"no-typographic-hierarchy"};
}
