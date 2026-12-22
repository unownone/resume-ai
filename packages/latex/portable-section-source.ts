import { safeHref } from "../domain/rich-text.ts";
import type { ResumeNode, RichTextRun } from "../domain/types.ts";

export const compoundDialect = "% resume-ai/source-dialect-v1 compound";
export const portableHeaderCommand = String.raw`\newcommand{\ResumeAIHeader}[1]{#1}`;
export const portableRoleDialect = "% resume-ai/source-dialect-v1 section-role-date-list";
export const portableSectionDialect = "% resume-ai/source-dialect-v1 section-list";
export const portableSectionCommands = String.raw`\newcommand{\ResumeAISection}[1]{#1}
\newcommand{\ResumeAIBullet}[1]{\textbullet{} #1}`;

export const portableRoleCommand = String.raw`\newcommand{\ResumeAIRole}[2]{#1\hfill {#2}}`;

export function parsePortableSectionSource(source: string, portraitAvailable = false): ResumeNode[] | null {
  const prefix=source.split(/\r?\n/,8);
  const compound=prefix.includes(compoundDialect);
  const withRole=compound||prefix.includes(portableRoleDialect);
  if ([compoundDialect,portableRoleDialect,portableSectionDialect].filter(x=>prefix.includes(x)).length!==1 ||
      !source.includes(portableSectionCommands) || source.length > 512 * 1024) return null;
  const preamble = source.slice(0,source.indexOf("\\begin{document}")).split(/\r?\n/u);
  const graphic="\\usepackage{graphicx}";
  const hasPortrait=compound&&preamble.includes(graphic);
  if(hasPortrait&&!portraitAvailable)return null;
  const payload = preamble.filter(line => line && !line.startsWith("%") && !(hasPortrait&&line===graphic));
  if (payload.length !== (compound ? 13 : withRole ? 12 : 11) ||
      payload[0] !== "\\documentclass{article}" ||
      !/^\\usepackage\[(?:a4paper|letterpaper),[a-z=0-9.,]+mm\]\{geometry\}$/u.test(payload[1]) ||
      payload.slice(2).join("\n") !== [
        "\\usepackage{fontspec,xcolor}","\\usepackage[normalem]{ulem}","\\usepackage[hidelinks]{hyperref}",
        portableSectionCommands,...(withRole ? [portableRoleCommand] : []),...(compound ? [portableHeaderCommand] : []),"\\setmainfont{Latin Modern Roman}","\\pagestyle{empty}",
        "\\setlength{\\parindent}{0pt}","\\setlength{\\parskip}{0pt}",
      ].join("\n")) return null;
  const boundary = source.match(/\\begin\{document\}\r?\n([\s\S]*?)\\end\{document\}\s*$/u);
  if (!boundary) return null;
  const rows = boundary[1].split(/\r?\n/u);
  if(hasPortrait && rows.shift()!==String.raw`\noindent\hfill\includegraphics[width=22mm,height=26mm,keepaspectratio]{assets/portrait.jpg}\par`)return null;
  if (rows[rows.length - 1] === "") rows.pop();
  if (!rows.length || rows.length % 4 !== 0 || rows.length > 240) return null;
  const nodes: ResumeNode[] = [];
  let section: ResumeNode | undefined;
  let list: ResumeNode | undefined;
  let role: ResumeNode | undefined;
  for (let i=0;i<rows.length;i+=4) {
    if (!/^\\vspace\{\d+(?:\.\d+)?bp\}$/u.test(rows[i]) ||
        !/^\{\\fontspec\{Latin Modern Roman\}\\fontsize\{\d+(?:\.\d+)?bp\}\{\d+(?:\.\d+)?bp\}\\selectfont$/u.test(rows[i+1]) ||
        !/^\\(?:raggedright|centering)(?:\\addfontfeatures\{LetterSpace=-?\d+(?:\.\d+)?\})?(?:\\bfseries)?\\color\[HTML\]\{[0-9a-f]{6}\}$/iu.test(rows[i+2])) return null;
    const id="tex-dialect-"+i/4;
    if(withRole && rows[i+3].startsWith("\\ResumeAIRole")) {
      if (!section || (!compound && (role || list))) return null;
      list=undefined;
      const payload=rows[i+3].slice("\\ResumeAIRole".length);
      const title=readGroup(payload);
      const detail=title && readGroup(title.rest);
      if (!title || !detail || detail.rest!=="\\par}") return null;
      const richText=parseInline(title.inner);
      const date=detail.inner.match(/^(?:\\fontspec\{Latin Modern Roman\})?\\fontseries\{m\}\\fontshape\{(?:it|n)\}\\fontsize\{\d+(?:\.\d+)?bp\}\{\d+(?:\.\d+)?bp\}\\selectfont (.+)$/u);
      const runs=date&&parseInline(date[1]);
      const text=richText?.map(r=>r.text).join("");
      if(!text?.trim() || !runs || runs.length!==1 || Object.keys(runs[0]).length!==1 ||
        !runs[0].text.trim() || runs[0].text.length>150 || text.includes(runs[0].text)) return null;
      role={id,type:"role",text,richText:richText!,dates:runs[0].text,children:[]};
      section.children!.push(role);
      continue;
    }
    const row=rows[i+3].match(/^\\ResumeAI(Header|Section|Bullet)\{([\s\S]*)\}\\par\}$/u);
    if (!row) return null;
    const richText = parseInline(row[2]);
    if (!richText?.length) return null;
    const text=richText.map(r=>r.text).join("");
    if (!text.trim()) return null;
    if (row[1]==="Header") {
      if(!compound||nodes.length)return null;
      nodes.push({id,type:"header",text,richText});
    } else if (row[1]==="Section") {
      section={id, type:"section", text, richText, children:[]};
      nodes.push(section);
      list=undefined;
      role=undefined;
    } else {
      if (!section || (withRole && !compound && !role)) return null;
      if (!list) {
        list={id:id+"-list",type:"list",text:"",children:[]};
        (role ?? section).children!.push(list);
      }
      list.children!.push({id,type:"bullet",text,richText});
    }
  }
  if(withRole && !compound && nodes.some(section=>section.children?.length!==1 || section.children[0].type!=="role" ||
      section.children[0].children?.length!==1)) return null;
  return nodes;
}
function readGroup(source:string) {
  if(source[0]!=="{") return null;
  let nested=1;
  for(let i=1;i<source.length;i++){
    if(source[i]==="\\"){i++; continue;}
    if(source[i]==="{")nested++;
    if(source[i]==="}"&&--nested===0)return {inner:source.slice(1,i),rest:source.slice(i+1)};
    if(nested>16)return null;
  }
  return null;
}

function parseInline(value: string): RichTextRun[] | null {
  let i=0;
  const runs: RichTextRun[]=[];
  const add=(text: string, marks: Omit<RichTextRun,"text">) => {
    const previous=runs[runs.length-1];
    if (previous && previous.href===marks.href && previous.bold===marks.bold && previous.italic===marks.italic &&
        previous.underline===marks.underline && previous.strike===marks.strike) previous.text+=text;
    else runs.push({text,...marks});
  };
  const aliases: Record<string,string>={textbackslash:"\\",textasciicircum:"^",textasciitilde:"~"};
  function part(marks: Omit<RichTextRun,"text">, depth: number): boolean {
    if (depth>8) return false;
    while (i<value.length && value[i]!=="}") {
      const c=value[i++];
      if (c!=="\\") {
        if (/[{}#%$&_~^\x00-\x1f\x7f]/u.test(c)) return false;
        add(c,marks);
      } else {
        const escaped=value[i];
        if (/[{}#%$&_]/u.test(escaped??"")) { add(escaped,marks); i++; continue; }
        const cmd=value.slice(i).match(/^[A-Za-z]+/u)?.[0];
        if (!cmd) return false;
        i+=cmd.length;
        if (value[i++]!=="{") return false;
        if (Object.hasOwn(aliases,cmd)) { if(value[i++]!=="}")return false; add(aliases[cmd],marks); continue; }
        let next=marks;
        if (cmd==="href") {
          const end=value.indexOf("}",i);
          if (end<0 || value.slice(i,end).includes("{")) return false;
          const href=safeHref(value.slice(i,end).replace(/\\([%#&_])/gu,"$1"));
          if (!href || marks.href) return false;
          i=end+1;
          if(value[i++]!=="{")return false;
          next={...marks,href};
        } else if (cmd==="textbf") next={...marks,bold:true};
        else if (cmd==="textit") next={...marks,italic:true};
        else if (cmd==="uline") next={...marks,underline:true};
        else if (cmd==="sout") next={...marks,strike:true};
        else return false;
        if (!part(next,depth+1) || value[i++]!=="}") return false;
      }
      if (runs.length>40) return false;
    }
    return true;
  }
  return value.length<=20_000 && part({},0) && i===value.length ? runs : null;
}
