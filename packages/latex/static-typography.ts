import { pdfSupportedFamily } from "../fonts/catalog.ts";
import type { ResumeDesign, Typography, DateTypography } from "../domain/types.ts";

export type StaticTexTypography={
 baseSize?:number;
 mainFont?:string;
 switches:ReadonlyMap<string,string>;
 size:(name:string)=>{size:number;lineHeight?:number}|undefined;
 margins?:Pick<ResumeDesign,"marginTop"|"marginRight"|"marginBottom"|"marginLeft">;
 paragraphGap?:number;
 list?:{itemGap:number;boundaryGap:number;indentPt:number};
 wrappers:ReadonlyMap<string,{kind:"section";size:string;bold:true}|{kind:"role";bold:true;italicDate:true}>;
};
export type TexSourceRowTypography=Pick<Typography,"font"|"size"|"weight"|"lineHeight"|"spaceBefore"|"italic"> & {date?:DateTypography;gapBasis?:"literal-item-gap"|"literal-list-boundary";previousSourceId?:string};
const bp=(texPt:number)=>Math.round(texPt*72/72.27*10000)/10000;
const physicalPt=(raw:string)=>{
 const match=/^([0-9]{1,3}(?:\.[0-9]{1,5})?)\s*(pt|bp|mm|cm|in)$/.exec(raw.trim());if(!match)return;
 const n=Number(match[1]),scale={pt:72/72.27,bp:1,mm:72/25.4,cm:720/25.4,in:72}[match[2] as "pt"|"bp"|"mm"|"cm"|"in"];
 const value=n*scale;return Number.isFinite(value)&&value>=0&&value<=180?Math.round(value*10000)/10000:undefined;
};
const found=(text:string,regex:RegExp)=>[...text.matchAll(regex)];
const count=(text:string,command:string)=>found(text,new RegExp("\\\\"+command+"\\b","g")).length;
const fontName=(name:string)=>/^[A-Za-z0-9 -]{1,100}$/.test(name)&&pdfSupportedFamily(name)?name:undefined;

// This is a bounded recognition of standard article size commands, not
// macro execution. Values are the authored LaTeX size*.clo font and baseline
// settings in TeX pt converted to physical PDF points.
const sizes:Record<number,Record<string,[number,number]>>={
 10:{tiny:[5,6],scriptsize:[7,8],footnotesize:[8,9.5],small:[9,11],normalsize:[10,12],large:[12,14],Large:[14.4,18],LARGE:[17.28,22],huge:[20.74,25],Huge:[24.88,30]},
 11:{tiny:[6,7],scriptsize:[8,9.5],footnotesize:[9,11],small:[10,12],normalsize:[10.95,13.6],large:[12,14],Large:[14.4,18],LARGE:[17.28,22],huge:[20.74,25],Huge:[24.88,30]},
 12:{tiny:[6,7],scriptsize:[8,9.5],footnotesize:[10,12],small:[10.95,13.6],normalsize:[12,14.5],large:[14.4,18],Large:[17.28,22],LARGE:[20.74,25],huge:[24.88,30],Huge:[24.88,30]},
};
function literalMap(raw:string):Map<string,string>|undefined{
 const out=new Map<string,string>();for(const part of raw.split(",")){
  const token=part.trim();const m=/^([a-zA-Z]+)\s*=\s*([^,{}]+)$/.exec(token);
  if(!m||out.has(m[1]))return;out.set(m[1],m[2].trim());
 }return out;
}

export function staticTexTypography(root:string,declarations:readonly string[],allSource:readonly string[],hasLocalArticle:boolean):StaticTexTypography{
 const pre=declarations.join("\n"),all=allSource.join("\n");
 const switches=new Map<string,string>(),wrappers=new Map<string,StaticTexTypography["wrappers"] extends ReadonlyMap<string,infer V>?V:never>();
 const empty:StaticTexTypography={switches,wrappers,size:()=>undefined};
 // Unmodelled code changes can rewrite declarations, register settings,
 // command definitions or input order. Refuse rather than infer.
 if(/\\(?:catcode|csname|directlua|scantokens|def|gdef|edef|xdef|let|renewcommand|DeclareRobustCommand|newenvironment|renewenvironment|AtBeginDocument|PassOptionsToPackage|PassOptionsToClass|if[a-zA-Z]*|else|fi|expandafter|endinput)\b/.test(all))return empty;
 const classes=found(root,/\\documentclass\s*\[([^\]{}]*)\]\s*\{article\}/g);
 const opts=classes.length===1?classes[0][1].split(",").map(v=>v.trim()):[];
 const base=opts.find(v=>/^(10|11|12)pt$/.test(v)),num=base?Number(base.slice(0,-2)):0;
 const article=!hasLocalArticle&&count(all,"documentclass")===1&&opts.length>=1&&opts.every(v=>/^(?:10|11|12)pt$|^(?:letterpaper|a4paper)$/.test(v))&&opts.filter(v=>/pt$/.test(v)).length===1;
 const safeSize=article&&!/\\(?:fontsize|DeclareMathSizes|@setfontsize)\b/.test(all);
 const safeLeading=safeSize&&!/\\(?:linespread|baselineskip|baselinestretch|selectfont)\b/.test(all);
 const size=(name:string)=>{
  const value=safeSize?sizes[num]?.[name]:undefined;if(!value)return;
  const [font,leading]=value;if(bp(font)<6||bp(font)>60)return;
  // Scoped display type can end before TeX executes the paragraph break.
  // Only base body leading is independently proven here.
  return {size:bp(font),lineHeight:safeLeading&&name==="normalsize"?Math.round(leading/font*10000)/10000:undefined};
 };
 const main=found(pre,/^\s*\\setmainfont\s*\{([^{}]+)\}\s*$/gm);
 const mainFont=main.length===1&&count(all,"setmainfont")===1&&!/\\(?:defaultfontfeatures|addfontfeatures|fontspec)\s*[\[{]/.test(all)?fontName(main[0][1].trim()):undefined;
 for(const match of found(pre,/^\s*\\newfontfamily\s*\\([A-Za-z]+)\s*\{([^{}]+)\}\s*$/gm)){
  const [,name,raw]=match,family=fontName(raw.trim());
  const occurrences=found(all,new RegExp("\\\\(?:newfontfamily|newcommand|providecommand)\\s*\\{?\\s*\\\\("+name+")\\b","g"));
  if(family&&occurrences.length===1)switches.set(name,family);
 }
 // Strict known forwarding structure only. Macro names have no semantics.
 for(const m of found(pre,/^\s*\\newcommand\s*\{\\([A-Za-z]+)\}\s*\[([12])\]\s*\{(.+)\}\s*$/gm)){
  const [,name,arity,body]=m;
  if(found(all,new RegExp("\\\\(?:newcommand|providecommand|newfontfamily)\\s*\\{?\\s*\\\\("+name+")\\b","g")).length!==1)continue;
  if(article&&arity==="2"&&/^\\textbf\s*\{#1\}\s*\\hfill\s*\\textit\s*\{#2\}\s*\\par$/.test(body)){
    wrappers.set(name,{kind:"role",bold:true,italicDate:true});continue;
  }
  const heading=/^(?:\\vspace\{[0-9.]+(?:pt|bp|mm)\})?\{\\(small|normalsize|large|Large|LARGE|huge|Huge)\s*\\bfseries\s*(?:\\color\{[A-Za-z]+\}\s*)?#1\}\s*\\par(?:\\vspace\{-?[0-9.]+(?:pt|bp|mm)\}\s*\{\\color\{[A-Za-z]+\}\\rule\{\\linewidth\}\{[0-9.]+(?:pt|bp|mm)\}\}\s*\\vspace\{[0-9.]+(?:pt|bp|mm)\}\s*\\par)?$/.exec(body);
  if(arity==="1"&&heading&&size(heading[1]))wrappers.set(name,{kind:"section",size:heading[1],bold:true});
 }
 let margins:StaticTexTypography["margins"];
 const geometry=found(pre,/^\s*\\geometry\s*\{([^{}]+)\}\s*$/gm);
 if(geometry.length===1&&count(all,"geometry")===1&&!/\\(?:newgeometry|restoregeometry|loadgeometry|paperwidth|paperheight|textwidth|textheight|oddsidemargin|evensidemargin|topmargin|hoffset|voffset)\b/.test(all)){
  const kv=literalMap(geometry[0][1].split(",").filter(v=>!/^\s*(?:a4paper|letterpaper)\s*$/.test(v)).join(","));
  const vals=kv&&["top","right","bottom","left"].map(k=>physicalPt(kv.get(k)??""));
  if(kv?.size===4&&vals?.every(v=>v!==undefined&&v*25.4/72<=60)){
   const values=vals.map(v=>Math.round(v!*25.4/72*10000)/10000);
   [margins]=[{marginTop:values[0],marginRight:values[1],marginBottom:values[2],marginLeft:values[3]}];
  }
 }
 const par=found(pre,/^\s*\\setlength\s*\{\\parskip\}\s*\{([^{}]+)\}\s*$/gm);
 const paragraphGap=par.length===1&&count(all,"parskip")===1?physicalPt(par[0][1]):undefined;
 const listMatch=found(pre,/^\s*\\setlist\s*\[itemize\]\s*\{([^{}]+)\}\s*$/gm);
 let list:StaticTexTypography["list"];
 if(paragraphGap!==undefined&&listMatch.length===1&&count(all,"setlist")===1&&!/\\(?:setlistdepth|itemsep|topsep|partopsep|parsep|listparindent|labelitemi|addtolength)\b/.test(all)&&
   /\\(?:usepackage|RequirePackage)\s*\{enumitem\}/.test(pre)){
  const kv=literalMap(listMatch[0][1]),itemGap=physicalPt(kv?.get("itemsep")??""),top=physicalPt(kv?.get("topsep")??""),indent=physicalPt(kv?.get("leftmargin")??"");
  if(kv?.size===5&&itemGap!==undefined&&top!==undefined&&indent!==undefined&&physicalPt(kv.get("parsep")??"")===0&&physicalPt(kv.get("partopsep")??"")===0&&itemGap<=40&&top+paragraphGap<=80)
   list={itemGap,boundaryGap:Math.round((top+paragraphGap)*10000)/10000,indentPt:indent};
 }
 return {baseSize:size("normalsize")?.size,mainFont,switches,size,margins,paragraphGap,list,wrappers};
}
