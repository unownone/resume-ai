import type { PaperSize,ResumeDesign } from "../domain/types.ts";
import type { EditableFlowPlan } from "../domain/flow-layout.ts";
import { flowLimits } from "../domain/flow-layout.ts";
import type { StaticTexTypography } from "./static-typography.ts";

type Bound={file:string;offset:number;row:number};
export type TexFlowEvent=Bound & ({kind:"begin";width:string;placement:string;entranceSkipPt?:number}|{kind:"end"}|{kind:"page"});
/** Relative top-aligned literal minipage entrance. All units are PDF points.
 * The first glue inside each vtop makes its reference point zero; the nested
 * colorbox contributes only its standard frame padding to the outer row's
 * height. Source glyph heights are supplied by the independently loaded face. */
export type TexColumnEntrance={leadId:string;leftId:string;rightId:string;baselinePt:number;paragraphGapPt:number;outerSkipPt:number;leftSkipPt:number;rightSkipPt:number;framePt:number;innerSkipPt:number};
export type TexLiteralInputSite={parent:string;child:string;lineStart:number;lineEnd:number};
export type TexColumnEndGlue={font:string;sizePt:number};
export type TexSourceFlow={columnEndGlue?:TexColumnEndGlue;columnEntrance?:TexColumnEntrance;segments:EditableFlowPlan;rowIds:string[];paper:PaperSize;margins:Pick<ResumeDesign,"marginTop"|"marginRight"|"marginBottom"|"marginLeft">};
const fraction=(x:string)=>/^0?\.\d{1,5}\s*\\linewidth$/.test(x)?Number(x.replace(/\s*\\linewidth$/,"")):undefined;
const round=(x:number)=>Math.round(x*10000)/10000;

// The inner minipage starts in vertical mode; a single stand-alone
// non-stretching vspace there is physical padding. At the other edge, require
// an explicit paragraph end before its single stand-alone vertical skip.
// Do not estimate the effect of arbitrary commands, starred skips, glue,
// repeated skips, or spacing inside a heading/paragraph.
function literalPanelEdgePadding(body:string):{top:number;bottom:number}|undefined{
 const edge=/^\\vspace\s*\{([0-9]{1,3}(?:\.[0-9]{1,5})?)\s*(pt|bp|mm)\}[ \t]*$/;
 const physical=(line:string)=>{const m=edge.exec(line.trim());if(!m)return;const n=Number(m[1])*({pt:72/72.27,bp:1,mm:72/25.4}[m[2] as "pt"|"bp"|"mm"]);return Number.isFinite(n)&&n>=0?n:undefined;};
 const lines=body.trim().split(/\r?\n/);let top=0,bottom=0;
 const beginsSkip=(line:string|undefined)=>/^\\vspace(?![A-Za-z])/.test(line?.trim()??"");
 if(beginsSkip(lines[0])){const n=physical(lines.shift()!);if(n===undefined||!lines.length||beginsSkip(lines.find(l=>l.trim())))return;top=n;}
 // Any trailing vspace on the last nonblank line must be a single
 // stand-alone command; an inline skip or an ambiguous group is not padding.
 if(/\\vspace(?![A-Za-z])/.test(lines.at(-1)??"")){
  const n=physical(lines.pop()!);if(n===undefined||!lines.length)return;
  const preceding=lines.join("\n").trimEnd();
  if(!/\\par$/.test(preceding)||beginsSkip(preceding.split(/\r?\n/).at(-1)))return;bottom=n;
 }
 return lines.some(l=>l.trim())?{top,bottom}:undefined;
}

/** Exact literal top-level pair only, observed at actual parser traversal
 * boundaries, not a second TeX interpreter. Unsupported page constructs are
 * deliberately left to the existing natural-flow warning. */
export function proveTexSourceFlow(events:readonly TexFlowEvent[],sources:ReadonlyMap<string,string>,declarations:readonly string[],rowCount:number,paper:PaperSize|undefined,margins:TexSourceFlow["margins"]|undefined,standard?:StaticTexTypography,inputSites:readonly TexLiteralInputSite[]=[],rawSource:(file:string)=>string|undefined=()=>undefined):TexSourceFlow|undefined{
 if(!paper||!margins||Object.values(margins).some(v=>typeof v!=="number"||!Number.isFinite(v)||v<0||v>60)||rowCount<3||rowCount>180)return;
 const all=[...sources.values()].join("\n");
 if(/\\(?:def|gdef|edef|xdef|let|renewcommand|newenvironment|renewenvironment|csname|catcode|if[a-zA-Z]*|else|fi|expandafter|fboxsep|fboxrule|columnsep|multicolsep|twocolumn|onecolumn|newgeometry|restoregeometry|textwidth|textheight|pagebreak|clearpage|vfill)\b|\\begin\s*\{(?:multicols|tabular\*?|tabularx|paracol|figure\*?|table\*?)\}/.test(all))return;
 if(/\\(?:advance|multiply|divide|dimexpr|glueexpr|hsize|makebox|parbox|raisebox|hspace|kern|hskip|hrulefill|leaders|rlap|llap|resizebox|scalebox|rotatebox)\b|\\(?:setlength|addtolength)\s*\{\s*\\linewidth\s*\}/.test(all))return;
 if([...all.matchAll(/\\begin\s*\{([^{}]+)\}/g)].some(m=>!["document","minipage","itemize","enumerate","description"].includes(m[1])))return;
 const minipages=events.filter(e=>e.kind!=="page");
 if(minipages.length!==4||minipages.map(e=>e.kind).join(",")!=="begin,end,begin,end")return;
 const [a,b,c,d]=minipages;
 if(a.kind!=="begin"||c.kind!=="begin"||a.file!==b.file||b.file!==c.file||c.file!==d.file||a.placement!=="t"||c.placement!=="t")return;
 const source=sources.get(a.file);if(!source||!/(?:^|\n)[ \t]*\\noindent[ \t]*$/.test(source.slice(0,a.offset))||!/^\s*\\hfill\s*$/.test(source.slice(b.offset,c.offset)))return;
 const lw=fraction(a.width),rw=fraction(c.width);
 if(lw===undefined||rw===undefined||lw<=0||rw<=0||lw+rw>=1||a.row>=b.row||b.row!==c.row||c.row>=d.row)return;
 const pages=events.filter(e=>e.kind==="page");
 if(pages.length>=flowLimits.segments||pages.some((p,i)=>p.row<d.row||p.row>=rowCount||i>0&&p.row<=pages[i-1].row)||pages.length&&pages[0].row!==d.row||!pages.length&&d.row!==rowCount)return;
 // Every explicit page boundary and minipage is known, including any nested
 // one allowed by an exact literal colorbox signature below.
 if((all.match(/\\newpage\b/g)??[]).length!==pages.length)return;
 const body=source.slice(a.offset,b.offset);
 const bounds=body.match(/^\\begin\s*\{minipage\}\s*\[t\]\s*\{[^{}]+\}\s*\\colorbox\s*\{([A-Za-z]+)\}\s*\{\s*\\begin\s*\{minipage\}\s*\[t\]\s*\{([^{}]+)\}([\s\S]*)\\end\s*\{minipage\}\s*\}\s*\\end\s*\{minipage\}$/);
 let panel:undefined|{color:string;paddingPt:[number,number,number,number]},left=lw;
 const width=(paper==="Letter"?612:210*72/25.4)-(margins.marginLeft!+margins.marginRight!)*72/25.4;
 if(!Number.isFinite(width)||width<100)return;
 const starts=(all.match(/\\begin\s*\{minipage\}/g)??[]).length;
 if(bounds){
  const inner=fraction(bounds[2]),name=bounds[1];
  const color=declarations.join("\n").match(new RegExp("^\\s*\\\\definecolor\\s*\\{"+name+"\\}\\s*\\{HTML\\}\\s*\\{([0-9A-Fa-f]{6})\\}\\s*$","gm"));
  const declaration= declarations.join("\n").match(new RegExp("^\\s*\\\\definecolor\\s*\\{"+name+"\\}\\s*\\{HTML\\}\\s*\\{([0-9A-Fa-f]{6})\\}\\s*$","m"));
  if((all.match(new RegExp("\\\\definecolor\\s*\\{"+name+"\\}","g"))??[]).length!==1||starts!==3||inner===undefined||inner<=0||inner>=1||color?.length!==1||!declaration||/\\(?:colorlet|providecolor|definecolorset)\b/.test(all))return;
  const padding=round(3*72/72.27);left=inner*lw+2*padding/width;
  if(left>lw||left*width-2*padding<flowLimits.minPanelBodyWidthPt)return;
  const edge=literalPanelEdgePadding(bounds[3]);
  if(!edge||/\\(?:newcommand|providecommand|newfontfamily)\s*\{?\s*\\(?:vspace|par|colorbox|fboxsep|minipage)\b/.test(all))return;
  const upper=round(3*72/72.27+edge.top),lower=round(3*72/72.27+edge.bottom);
  if(upper>flowLimits.maxPanelPaddingPt||lower>flowLimits.maxPanelPaddingPt)return;
  panel={color:"#"+declaration[1].toLowerCase(),paddingPt:[upper,padding,lower,padding]};
 }else if(starts!==2)return;
 const gap=round((1-rw-left)*width),ratio=round(left/(left+rw));
 if(gap<flowLimits.minGutterPt||gap>flowLimits.maxGutterPt||ratio<flowLimits.minFraction||ratio>flowLimits.maxFraction)return;
 const rowIds=Array.from({length:rowCount},(_,i)=>"tex-"+i),ids=(x:number,y:number)=>rowIds.slice(x,y);
 const segments:EditableFlowPlan=[{mode:"columns",lead:ids(0,a.row),left:ids(a.row,b.row),right:ids(c.row,d.row),newPage:false,leftFraction:ratio,gutterPt:gap,readingOrder:"left-first",...(panel?{leftPanel:panel}:{})}];
 for(let i=0;i<pages.length;i++)segments.push({mode:"single",blocks:ids(pages[i].row,pages[i+1]?.row??rowCount),newPage:true});
 // A deliberately narrow extension of the literal [t] pair proof: both
 // columns start with a proved positive vspace heading; the left colorbox
 // contains a separate leading vspace; the outer paragraph explicitly ends
 // before one standalone positive vspace. Unknown kernels or nonliteral
 // mode/spacing boundaries must not gain a physical entrance proposal.
 let columnEntrance:TexColumnEntrance|undefined;
 if(standard?.untracked&&standard.normalBaselinePt!==undefined&&standard.paragraphGap!==undefined&&bounds&&panel&&a.row>0){
  const skip=a.entranceSkipPt;
  const leftBody=bounds[3].trim(),leftSkip=leftBody.match(/^\\vspace\s*\{[^{}]+\}[ \t]*\r?\n/);
  const rightBody=source.slice(c.offset,d.offset).match(/^\\begin\s*\{minipage\}\s*\[t\]\s*\{[^{}]+\}([\s\S]*)\\end\s*\{minipage\}$/)?.[1];
  const header=(raw:string|undefined)=>raw?.trim().match(/^\\([A-Za-z]+)\{([^{}\\$%~\r\n]+)\}(?=\s|$)/);
  const left=leftSkip&&header(leftBody.slice(leftSkip[0].length)),right=header(rightBody);
  const l=left&&standard.wrappers.get(left[1]),r=right&&standard.wrappers.get(right[1]);
  if(skip!==undefined&&l?.kind==="section"&&r?.kind==="section"&&l.spacing&&r.spacing&&l.spacing.prePt>0&&r.spacing.prePt>0){
   const outer=skip,edge=literalPanelEdgePadding(bounds[3]);
   if(outer>0&&outer<=24&&edge&&edge.top>0&&edge.top<=24){
    columnEntrance={leadId:rowIds[a.row-1],leftId:rowIds[a.row],rightId:rowIds[c.row],baselinePt:standard.normalBaselinePt,paragraphGapPt:standard.paragraphGap,
      outerSkipPt:outer,leftSkipPt:l.spacing.prePt,rightSkipPt:r.spacing.prePt,framePt:round(3*72/72.27),innerSkipPt:round(edge.top)};
   }
  }
 }
 // The trailing EOF of a literal input can leave one ordinary font-space
 // within the hfill paragraph before the next input's initial blank line.
 // Keep this separate from the geometry until a known historical face is
 // explicitly reviewed; a TeX family declaration alone is not its version.
 let columnEndGlue:TexColumnEndGlue|undefined;
 if(standard?.untracked&&standard.mainFont&&standard.baseSize&&pages.length&&d.file!==pages[0].file){
  const endSites=inputSites.filter(site=>site.child===d.file),nextSites=inputSites.filter(site=>site.child===pages[0].file);
  const tail=rawSource(d.file)?.slice(d.offset),head=rawSource(pages[0].file)?.slice(0,pages[0].offset);
  // Exact independently reproduced boundary: one final literal line end,
  // a separate adjacent braced input, and a single opening blank line.
  // Comments, additional paragraphs, commands and nonliteral input do not
  // earn the proof. Parser visits establish actual resolved file identity.
  if(endSites.length===1&&nextSites.length===1&&endSites[0].parent===nextSites[0].parent&&
     nextSites[0].lineStart===endSites[0].lineEnd+1&&tail!==undefined&&/^[ \t]*\r?\n$/.test(tail)&&head!==undefined&&/^\r?\n[ \t]*$/.test(head)){
   columnEndGlue={font:standard.mainFont,sizePt:standard.baseSize};
  }
 }
 return {segments,rowIds,paper,margins,...(columnEntrance?{columnEntrance}:{}),...(columnEndGlue?{columnEndGlue}:{})};
}
