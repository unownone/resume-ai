import { pdfSupportedFamily } from "../fonts/catalog.ts";
import type { ResumeDesign, Typography, DateTypography } from "../domain/types.ts";

export type StaticTexTypography={
 baseSize?:number;
 /** Authored declarations, not a proof of effective native line metrics. */
 declaredSize?:number;
 declaredMargins?:Pick<ResumeDesign,"marginTop"|"marginRight"|"marginBottom"|"marginLeft">;
 declaredFont?:string;
 literalInline?:true;
 normalBaselinePt?:number;
 topSkipPt?:number;
 untracked?:true;
 mainFont?:string;
 switches:ReadonlyMap<string,string>;
 size:(name:string)=>{size:number;lineHeight?:number}|undefined;
 margins?:Pick<ResumeDesign,"marginTop"|"marginRight"|"marginBottom"|"marginLeft">;
 paragraphGap?:number;
 list?:{itemGap:number;boundaryGap:number;indentPt:number;marker?:TexItemizeGeometry};
 ink?:{defaultColor?:string;colors:ReadonlyMap<string,string>;linkColor?:string;underlineLinks?:false};
 wrappers:ReadonlyMap<string,{kind:"section";size:string;bold:true;colorName?:string;spacing?:{prePt:number;ruleBeforePt:number;ruleAfterPt:number;ruleWidthPt:number;ruleColorName:string}}|{kind:"role";bold:true;italicDate:true}>;
};
export type TexItemizeGeometry={bodyIndentPt:number;labelGapPt:number;marker:"bullet";font:string;sizePt:number;weight:400;italic:false;color?:string};
export type TexSourceRowTypography=Pick<Typography,"font"|"size"|"weight"|"lineHeight"|"spaceBefore"|"italic"|"color"|"letterSpacing"|"align"> & {inlineAfterSourceId?:string;literalRaggedMarked?:true;literalMarkedNaturalPrefix?:true;literalLinkedBullet?:true;literalSentenceSpaces?:number[];literalPlainRagged?:true;itemize?:TexItemizeGeometry;date?:DateTypography;gapBasis?:"literal-item-gap"|"literal-list-boundary";previousSourceId?:string;baselinePitch?:{previousSourceId:string;distancePt:number;basis:"literal-paragraph"|"literal-section-entry"|"literal-section-exit"|"literal-list-section-entry"|"literal-list-role-entry"|"literal-role-list-entry"|"literal-paragraph-list-entry"|"literal-list-paragraph-entry"};topSkip?:{distancePt:number;basis:"literal-article-first-display"|"literal-article-page-heading"};divider?:{color:string;widthPt:number;baselineDistancePt:number}};
const bp=(texPt:number)=>Math.round(texPt*72/72.27*10000)/10000;
const physicalPt=(raw:string)=>{
 const match=/^([0-9]{1,3}(?:\.[0-9]{1,5})?)\s*(pt|bp|mm|cm|in)$/.exec(raw.trim());if(!match)return;
 const n=Number(match[1]),scale={pt:72/72.27,bp:1,mm:72/25.4,cm:720/25.4,in:72}[match[2] as "pt"|"bp"|"mm"|"cm"|"in"];
 const value=n*scale;return Number.isFinite(value)&&value>=0&&value<=180?Math.round(value*10000)/10000:undefined;
};
const signedPhysicalPt=(raw:string)=>{const negative=raw.startsWith("-");const n=physicalPt(negative?raw.slice(1):raw);return n===undefined?undefined:negative?-n:n;};
export function literalSourceSize(raw:string){const n=physicalPt(raw);return n!==undefined&&n>=6&&n<=60?n:undefined;}
const found=(text:string,regex:RegExp)=>[...text.matchAll(regex)];
const count=(text:string,command:string)=>found(text,new RegExp("\\\\"+command+"\\b","g")).length;
export const literalSourceFont=(name:string)=>/^[A-Za-z0-9 -]{1,100}$/.test(name)&&pdfSupportedFamily(name)?name:undefined;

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

export function staticTexTypography(root:string,declarations:readonly string[],allSource:readonly string[],hasLocalArticle:boolean,localFiles:readonly string[]=[],reachableStyles:ReadonlyMap<string,string>=new Map()):StaticTexTypography{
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
 // Literal declarations must remain independent from native metric proofs.
 // Recognize only a standard article and known package names; an unknown
 // local package or a redefined selector may change the meaning of tokens.
 const simpleArticle=!hasLocalArticle&&count(all,"documentclass")===1&&/\\documentclass\s*(?:\[[^\]{}]*\])?\s*\{article\}/.test(root);
 const declarationPackages=found(pre,/\\(?:usepackage|RequirePackage)\s*(?:\[(?:[^\]{}]|\{[^{}]*\})*\])?\s*\{([A-Za-z0-9,-]+)\}/g);
 const declarationSafe=simpleArticle&&!localFiles.some(f=>/\.(?:sty|cls|clo|ltx)$/i.test(f))&&
  declarationPackages.length===count(all,"usepackage")+count(all,"RequirePackage")&&
  declarationPackages.every(m=>m[1].split(",").every(n=>["fontspec","geometry","enumitem","xcolor","hyperref","graphicx","ulem","parskip","array","tabularx","multicol"].includes(n)))&&
  !/\\(?:newcommand|providecommand|newfontfamily)\s*\{?\s*\\(?:fontspec|fontsize|selectfont|setmainfont|geometry|normalsize)\b/.test(all);
 const literalInline=declarationSafe&&!/\\(?:newcommand|providecommand|newenvironment)\b/.test(all)&&!/\\(?:defaultfontfeatures|addfontfeatures|fontdimen|fontencoding|fontfamily|DeclareFontShape|DeclareMathSizes|@setfontsize|scalebox|resizebox|magnification|mag)\b/.test(all);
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
 const declaredFont=declarationSafe&&main.length===1&&count(all,"setmainfont")===1&&!/\\(?:defaultfontfeatures|addfontfeatures)\b/.test(all)?literalSourceFont(main[0][1].trim()):undefined;
 const declaredSize=declarationSafe&&article?bp(sizes[num].normalsize[0]):undefined;
 const mainFont=main.length===1&&count(all,"setmainfont")===1&&!/\\(?:defaultfontfeatures|addfontfeatures|fontspec)\s*[\[{]/.test(all)?literalSourceFont(main[0][1].trim()):undefined;
 for(const match of found(pre,/^\s*\\newfontfamily\s*\\([A-Za-z]+)\s*\{([^{}]+)\}\s*$/gm)){
  const [,name,raw]=match,family=literalSourceFont(raw.trim());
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
  const heading=/^(?:\\vspace\{([0-9.]+(?:pt|bp|mm))\})?\{\\(small|normalsize|large|Large|LARGE|huge|Huge)\s*\\bfseries\s*(?:\\color\{([A-Za-z][A-Za-z0-9]{0,63})\}\s*)?#1\}\s*\\par(?:\\vspace\{(-?[0-9.]+(?:pt|bp|mm))\}\s*\{\\color\{([A-Za-z][A-Za-z0-9]{0,63})\}\\rule\{\\linewidth\}\{([0-9.]+(?:pt|bp|mm))\}\}\s*\\vspace\{([0-9.]+(?:pt|bp|mm))\}\s*\\par)?$/.exec(body);
  if(arity==="1"&&heading&&size(heading[2])){
    const prePt=heading[1]?physicalPt(heading[1]):0,before=heading[4]?signedPhysicalPt(heading[4]):undefined,after=heading[7]?physicalPt(heading[7]):undefined,width=heading[6]?physicalPt(heading[6]):undefined;
    const spacing=prePt!==undefined&&prePt<=24&&before!==undefined&&Math.abs(before)<=12&&after!==undefined&&after<=24&&width!==undefined&&width>=.25&&width<=3?{prePt,ruleBeforePt:before,ruleAfterPt:after,ruleWidthPt:width,ruleColorName:heading[5]}:undefined;
    wrappers.set(name,{kind:"section",size:heading[2],bold:true,...(heading[3]?{colorName:heading[3]}:{}),...(spacing?{spacing}:{})});
  }
 }
 let ink:StaticTexTypography["ink"];
 // Literal xcolor declarations from ordinary article sources. Unknown
 // packages/options, dynamic color mutation, name redefinitions or unparsed
 // declarations cannot establish source default ink or hyperlink decoration.
 const packageMatches=found(pre,/\\(?:usepackage|RequirePackage)\s*\{([a-zA-Z0-9,-]+)\}/g);
 const supportedPackages=new Set(["fontspec","geometry","enumitem","xcolor","hyperref","graphicx","parskip","array","tabularx","multicol"]);
 const packages=packageMatches.flatMap(m=>m[1].split(","));
 const localNames=localFiles.filter(x=>/\.sty$/i.test(x)).map(x=>x.split("/").at(-1)!.slice(0,-4));
 const topPackages=new Set(["fontspec","geometry","enumitem","xcolor","hyperref","graphicx"]);
 const safeTopPreamble=pre.split("\n").every(line=>{
   const x=line.trim();if(!x)return true;
   const macro=/^\\newcommand\s*\{\\([A-Za-z]+)\}/u.exec(x);
   if(macro)return wrappers.has(macro[1]);
   const metadata=/^\\ProvidesPackage\s*\{([A-Za-z0-9-]+)\}\s*(?:\[[^\]{}\\]*\])?$/u.exec(x);
   if(metadata)return localNames.includes(metadata[1]);
   return /^\\(?:documentclass\s*\[[^\]{}]+\]\s*\{article\}|(?:usepackage|RequirePackage)\s*\{[A-Za-z0-9,-]+\}|setmainfont\s*\{[^{}\\]+\}|newfontfamily\s*\\[A-Za-z]+\s*\{[^{}\\]+\}|geometry\s*\{[^{}\\]+\}|definecolor\s*\{[A-Za-z][A-Za-z0-9]*\}\s*\{HTML\}\s*\{[A-Fa-f0-9]{6}\}|hypersetup\s*\{(?:[^{}\\]|\{[^{}\\]*\})*\}|pagestyle\s*\{empty\}|raggedright|setlist\s*\[itemize\]\s*\{[^{}\\]+\}|setlength\s*\{\\(?:parindent|parskip)\}\s*\{[0-9.]+(?:pt|bp|mm)\})$/u.test(x);
 });
 // A resolved local style can contribute the same static declarations as
 // a loose document, but only if its entire source is in the literal preamble
 // grammar, its identity is unique, and no standard package/class is shadowed.
 const localPaths=localFiles.filter(x=>/\.sty$/i.test(x));
 const literalLocal=localPaths.length>0&&localNames.length===new Set(localNames).size&&
   reachableStyles.size===localPaths.length&&safeTopPreamble&&
   !localFiles.some(x=>/\.(?:cls|clo|ltx)$/i.test(x))&&
   packageMatches.length===count(all,"usepackage")+count(all,"RequirePackage")&&
   localPaths.every(path=>{
    const name=path.split("/").at(-1)!.slice(0,-4),src=reachableStyles.get(path);
    if(!src||!/^[-A-Za-z0-9]+$/.test(name)||supportedPackages.has(name)||packages.filter(p=>p===name).length!==1)return false;
    const meta=found(src,/^\s*\\ProvidesPackage\s*\{([A-Za-z0-9-]+)\}\s*(?:\[[^\]{}\\]*\])?\s*$/gm);
    return meta.length===1&&count(src,"ProvidesPackage")===1&&meta[0][1]===name;
   })&&count(pre,"ProvidesPackage")===localPaths.length;
 const exactLocalPackages=literalLocal?localNames:[];
 const simplePackages=packageMatches.length===count(pre,"usepackage")+count(pre,"RequirePackage")&&packages.every(p=>supportedPackages.has(p)||exactLocalPackages.includes(p))&&(!localPaths.length||literalLocal);
 if(article&&simplePackages&&packages.includes("xcolor")&&!/\\(?:newcommand|providecommand|newfontfamily)\s*\{?\s*\\(?:color|textcolor|definecolor|hypersetup|href|url|normalcolor)\b/u.test(all)&&!/\\(?:colorlet|definecolors|providecolor|pagecolor|nopagecolor|selectcolormodel|colorseries|resetcolorseries)\b/.test(all)){
  const colors=new Map<string,string>([["black","#000000"]]);
  const declarations=found(pre,/^\s*\\definecolor\s*\{([A-Za-z][A-Za-z0-9]{0,63})\}\s*\{HTML\}\s*\{([0-9A-Fa-f]{6})\}\s*$/gm);
  let valid=declarations.length===count(all,"definecolor");
  for(const m of declarations){if(colors.has(m[1]))valid=false;colors.set(m[1],"#"+m[2].toLowerCase());}
  // Color commands in recognized literal forwarding wrappers are scoped;
  // any other preamble color command could alter the document default.
  const clean=pre.split("\n").filter(line=>{const match=/^\s*\\newcommand\s*\{\\([A-Za-z]+)\}/.exec(line);return !match||!wrappers.has(match[1]);}).join("\n");
  if(valid&&!/\\(?:color|textcolor|normalcolor)\b/.test(clean)){
    ink={defaultColor:"#000000",colors};
    const configs=found(pre,/^\s*\\hypersetup\s*\{((?:[^{}]|\{[^{}]*\})*)\}\s*$/gm);
    if(packages.includes("hyperref")&&configs.length===count(all,"hypersetup")){
      let linkColor:string|undefined,validLinks=true;
      for(const m of configs){
        const parts=m[1].split(",").map(x=>x.trim());
        if(parts.every(x=>/^(?:pdftitle|pdfauthor|pdfsubject|pdfkeywords)\s*=\s*\{[^{}\\]*\}$/u.test(x)))continue;
        const settings=new Map<string,string>();
        for(const part of parts){const match=/^([a-zA-Z]+)\s*=\s*([a-zA-Z0-9]+|\{0\s+0\s+0\})$/u.exec(part);if(!match||settings.has(match[1])){validLinks=false;break;}settings.set(match[1],match[2]);}
        const url=colors.get(settings.get("urlcolor")??""),internal=colors.get(settings.get("linkcolor")??"");
        if(!validLinks||settings.size!==4||settings.get("colorlinks")!=="true"||!/^\{0\s+0\s+0\}$/u.test(settings.get("pdfborder")??"")||linkColor||!url||url!==internal){validLinks=false;break;}
        linkColor=url;
      }
      if(validLinks&&linkColor){ink.linkColor=linkColor;ink.underlineLinks=false;}
    }
  }
 }
 let margins:StaticTexTypography["margins"];
 const geometry=found(pre,/^\s*\\geometry\s*\{([^{}]+)\}\s*$/gm);
 const geometryPackageOptions=found(pre,/\\(?:usepackage|RequirePackage)\s*\[([^\]{}]+)\]\s*\{geometry\}/g);
 if(geometry.length===1&&!geometryPackageOptions.length&&count(all,"geometry")===1&&!/\\(?:newgeometry|restoregeometry|loadgeometry|paperwidth|paperheight|textwidth|textheight|oddsidemargin|evensidemargin|topmargin|hoffset|voffset)\b/.test(all)){
  const kv=literalMap(geometry[0][1].split(",").filter(v=>!/^\s*(?:a4paper|letterpaper)\s*$/.test(v)).join(","));
  const vals=kv&&["top","right","bottom","left"].map(k=>physicalPt(kv.get(k)??""));
  if(kv?.size===4&&vals?.every(v=>v!==undefined&&v*25.4/72<=60)){
   const values=vals.map(v=>Math.round(v!*25.4/72*10000)/10000);
   [margins]=[{marginTop:values[0],marginRight:values[1],marginBottom:values[2],marginLeft:values[3]}];
  }
 }
 // Geometry package options are the same authored declarations as a
 // standalone geometry command. Accept one unambiguous literal option set,
 // never interpret relative expressions, competing declarations or lengths.
 let declaredMargins:StaticTexTypography["margins"];
 if(!margins&&declarationSafe&&declarationPackages.filter(m=>m[1].split(",").includes("geometry")).length===1&&count(all,"geometry")===geometry.length&&
    !/\\(?:newgeometry|restoregeometry|loadgeometry|paperwidth|paperheight|textwidth|textheight|oddsidemargin|evensidemargin|topmargin|hoffset|voffset)\b/.test(all)){
   const loads=geometryPackageOptions;
   const options=loads.length===1&&geometry.length===0?loads[0][1]:loads.length===0&&geometry.length===1?geometry[0][1]:undefined;
   const kv=options&&literalMap(options.split(",").filter(v=>!/^\s*(?:a4paper|letterpaper)\s*$/.test(v)).join(","));
   if(kv){
     const raw=kv.size===1&&kv.has("margin")?Array(4).fill(kv.get("margin")):kv.size===4?["top","right","bottom","left"].map(k=>kv.get(k)):undefined;
     const vals=raw?.map(v=>physicalPt(v??""));
     if(vals?.every(v=>v!==undefined&&v*25.4/72<=60)){
       const values=vals.map(v=>Math.round(v!*25.4/72*10000)/10000);
       declaredMargins={marginTop:values[0],marginRight:values[1],marginBottom:values[2],marginLeft:values[3]};
     }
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
 // Standard 10pt article first-level itemize labelsep=.5em (5 TeX pt).
 const allowedListPackages=new Set(["fontspec","geometry","enumitem","xcolor","hyperref","graphicx",...localNames]);
 const safeLocalList=!localFiles.some(x=>/(?:^|\/)(?:enumitem|fontspec|article|size1[012]|latex)\.(?:sty|cls|clo|ltx)$/i.test(x));
 const safeListPreamble=pre.split("\n").every(line=>{
  const x=line.trim();if(!x)return true;
  const macro=/^\\newcommand\s*\{\\([A-Za-z]+)\}/.exec(x);
  if(macro)return wrappers.has(macro[1]);
  return /^\\(?:documentclass|ProvidesPackage|usepackage|RequirePackage|setmainfont|newfontfamily|geometry|definecolor|hypersetup|pagestyle|raggedright|setlist)\b/.test(x)||/^\\setlength\s*\{\\(?:parindent|parskip)\}/.test(x);
 });
 if(list&&article&&num===10&&mainFont&&safeSize&&safeLocalList&&safeListPreamble&&
    packageMatches.length===count(pre,"usepackage")+count(pre,"RequirePackage")&&packages.every(p=>allowedListPackages.has(p))&&
    !/\\(?:labelsep|labelwidth|labelindent|itemindent|leftmargin(?:i{1,3}|iv|v|vi)?|rightmargin|makelabel|labelitem(?:i{1,3}|iv|font)|textbullet|setlistdepth|newlist|renewlist|setlabel|fontencoding|fontfamily|fontseries|fontshape|mathversion|AtEndPreamble|AtBeginEnvironment|BeforeBeginEnvironment|AfterEndEnvironment|AddToHook|list|trivlist|advance|multiply|divide|dimexpr|glueexpr)\b/.test(all)&&
    !/\\begin\s*\{(?:enumerate|description|list|trivlist)\}/.test(all)&&
    !/\\(?:newcommand|providecommand)\s*\{?\s*\\(?:item|itemize|enditemize|normalfont|normalsize|selectfont)\b/.test(all)&&
    list.indentPt>=bp(8)&&list.indentPt<=80){
   list.marker={bodyIndentPt:list.indentPt,labelGapPt:bp(5),marker:"bullet",font:mainFont,sizePt:bp(10),weight:400,italic:false,...(ink?.defaultColor?{color:ink.defaultColor}:{})};
 }
 // Standard 10pt article size10.clo initializes topskip to 10 TeX pt.
 // Require exact known geometry, packages, and a static literal preamble.
 // Exact recognized article and literal known package declarations have
 // no added tracking unless font features or spacing commands say otherwise.
 // Only mark a row after its own independently observed face/size is known.
 const literalTrackingCommands=new Set(["documentclass","ProvidesPackage","usepackage","RequirePackage","setmainfont","newfontfamily","geometry","definecolor","hypersetup","setlength","parindent","parskip","pagestyle","raggedright","setlist","newcommand","begin","end","input","include","par","item","textbf","textit","emph","underline","uline","sout","bfseries","mdseries","itshape","upshape","normalfont","normalsize","tiny","scriptsize","footnotesize","small","large","Large","LARGE","huge","Huge","color","href","url","quad","qquad","hfill","vspace","rule","linewidth","noindent","newpage","colorbox","textbullet","textemdash","textendash","textbackslash","textasciicircum","textasciitilde","textbar",...wrappers.keys(),...switches.keys()]);
 const literalTrackingBody=found(all,/\\([A-Za-z]+)/gu).every(m=>literalTrackingCommands.has(m[1]));
 const untracked=article&&safeSize&&mainFont&&safeLocalList&&safeTopPreamble&&literalTrackingBody&&
   packageMatches.length===count(pre,"usepackage")+count(pre,"RequirePackage")&&packages.every(p=>allowedListPackages.has(p))&&
   !/\\(?:textls|lsstyle|letterspace|letterspacing|tracking|sodef|microtypesetup|SetTracking|addfontfeatures|defaultfontfeatures|fontspec|fontdimen|kern|mkern|hskip|hspace|scalebox|resizebox|fontseries|fontshape|fontfamily|selectfont)\b/iu.test(all)&&
   !/(?:LetterSpace|Tracking|Scale)\s*=/iu.test(all)?true:undefined;
 const topSkipPt=article&&num===10&&safeSize&&safeLeading&&geometry.length===1&&margins&&mainFont&&safeTopPreamble&&
   (!localFiles.some(f=>/\.(?:sty|cls|clo|ltx)$/iu.test(f))||literalLocal)&&packageMatches.length===count(pre,"usepackage")+count(pre,"RequirePackage")&&
   packages.includes("geometry")&&packages.includes("fontspec")&&packages.every(p=>topPackages.has(p)||exactLocalPackages.includes(p))&&
   !/\\(?:topskip|topmargin|headheight|headsep|footskip|voffset|enlargethispage|newgeometry|restoregeometry|loadgeometry|shipout|output|AtBeginShipout|AddToHook|fontdimen|fontspec|defaultfontfeatures|addfontfeatures|DeclareFontShape|vfil|vfill|vskip|kern|raisebox|smash|nointerlineskip|offinterlineskip|maketitle|titlepage|thispagestyle|clearpage|pagebreak)\b/u.test(all)&&
   !/\\(?:newcommand|providecommand|newfontfamily)\s*\{?\s*\\(?:topskip|Huge|huge|LARGE|Large|large|normalsize|par|raggedright|bfseries|newpage|vspace)\b/u.test(all)?bp(10):undefined;
 return {declaredFont,declaredSize,declaredMargins,...(literalInline?{literalInline:true as const}:{}),baseSize:size("normalsize")?.size,normalBaselinePt:safeLeading?bp(sizes[num].normalsize[1]):undefined,mainFont,switches,size,margins,paragraphGap,list,wrappers,ink,...(untracked?{untracked}:{}),...(topSkipPt!==undefined?{topSkipPt}:{})};
}
