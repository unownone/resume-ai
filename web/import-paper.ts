import type {PaperSize} from "../packages/domain/types.ts";
export function uniformPdfPaper(pages:readonly {widthPt:number;heightPt:number;rotation:number}[]):PaperSize|undefined {
 const sizes=[["Letter",612,792],["A4",210*72/25.4,297*72/25.4]] as const;
 return pages.length ? sizes.find(([,w,h])=>pages.every(p=>p.rotation===0&&Math.abs(p.widthPt-w)<.2&&Math.abs(p.heightPt-h)<.2))?.[0] : undefined;
}
export function literalTexPaper(source:string):PaperSize|undefined {
 const clean=source.replace(/(^|[^\\])%[^\r\n]*/g,"$1");
 const cut=clean.search(/\\begin\s*\{document\}/);
 if(cut<0||/\\(?:paperwidth|paperheight|pdfpagewidth|pdfpageheight|pagewidth|pageheight|papersize|special|newgeometry|restoregeometry|loadgeometry|PassOptionsToPackage|input|include|setlength|addtolength|def|newcommand|renewcommand|csname)\b/.test(clean)||/\\(?:geometry|usepackage|documentclass)\b/.test(clean.slice(cut)))return;
 let classes=0,invalid=false;
 const hints=new Set<PaperSize>();
 const rest=clean.slice(0,cut).replace(/\\(documentclass|usepackage)\s*(?:\[([^\]]*)\])?\s*\{([^{}]*)\}|\\(geometry|pagestyle)\s*\{([^{}]*)\}/g,(_m,kind?:string,opts?:string,arg?:string,cmd?:string,value?:string)=>{
   if(kind==="documentclass"){classes++;if(!/^(article|report|book)$/.test(arg?.trim()??""))invalid=true;}
   if(kind==="usepackage"&&!/^(geometry|hyperref|xcolor|graphicx)$/.test(arg?.trim()??""))invalid=true;
   if(kind==="usepackage"&&arg?.trim()!=="geometry"){if(/paper|landscape|portrait/i.test(opts??""))invalid=true;return "";}
   for(const raw of (cmd==="geometry"?value:opts)?.split(",")??[]){
     const token=raw.trim().toLowerCase();
     if(/^(?:paper=)?letterpaper$/.test(token))hints.add("Letter");
     else if(/^(?:paper=)?a4paper$/.test(token))hints.add("A4");
     else if(/paper|landscape|layout|width|height|[\\{}]/.test(token))invalid=true;
   }
   return "";
 });
 return !rest.trim()&&!invalid&&classes===1&&hints.size===1?[...hints][0]:undefined;
}
