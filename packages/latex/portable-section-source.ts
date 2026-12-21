import { safeHref } from "../domain/rich-text.ts";
import type { ResumeNode, RichTextRun } from "../domain/types.ts";

export const portableSectionDialect = "% resume-ai/source-dialect-v1 section-list";
export const portableSectionCommands = String.raw`\newcommand{\ResumeAISection}[1]{#1}
\newcommand{\ResumeAIBullet}[1]{\textbullet{} #1}`;

export function parsePortableSectionSource(source: string): ResumeNode[] | null {
  if (!source.split(/\r?\n/, 8).includes(portableSectionDialect) ||
      !source.includes(portableSectionCommands) || source.length > 512 * 1024) return null;
  const preamble = source.slice(0,source.indexOf("\\begin{document}")).split(/\r?\n/u);
  const payload = preamble.filter(line => line && !line.startsWith("%"));
  if (payload.length !== 11 ||
      payload[0] !== "\\documentclass{article}" ||
      !/^\\usepackage\[(?:a4paper|letterpaper),[a-z=0-9.,]+mm\]\{geometry\}$/u.test(payload[1]) ||
      payload.slice(2).join("\n") !== [
        "\\usepackage{fontspec,xcolor}","\\usepackage[normalem]{ulem}","\\usepackage[hidelinks]{hyperref}",
        portableSectionCommands,"\\setmainfont{Latin Modern Roman}","\\pagestyle{empty}",
        "\\setlength{\\parindent}{0pt}","\\setlength{\\parskip}{0pt}",
      ].join("\n")) return null;
  const boundary = source.match(/\\begin\{document\}\r?\n([\s\S]*?)\\end\{document\}\s*$/u);
  if (!boundary) return null;
  const rows = boundary[1].split(/\r?\n/u);
  if (rows[rows.length - 1] === "") rows.pop();
  if (!rows.length || rows.length % 4 !== 0 || rows.length > 240) return null;
  const nodes: ResumeNode[] = [];
  let section: ResumeNode | undefined;
  let list: ResumeNode | undefined;
  for (let i=0;i<rows.length;i+=4) {
    if (!/^\\vspace\{\d+(?:\.\d+)?bp\}$/u.test(rows[i]) ||
        !/^\{\\fontspec\{Latin Modern Roman\}\\fontsize\{\d+(?:\.\d+)?bp\}\{\d+(?:\.\d+)?bp\}\\selectfont$/u.test(rows[i+1]) ||
        !/^\\(?:raggedright|centering)(?:\\addfontfeatures\{LetterSpace=-?\d+(?:\.\d+)?\})?(?:\\bfseries)?\\color\[HTML\]\{[0-9a-f]{6}\}$/iu.test(rows[i+2])) return null;
    const row=rows[i+3].match(/^\\ResumeAI(Section|Bullet)\{([\s\S]*)\}\\par\}$/u);
    if (!row) return null;
    const richText = parseInline(row[2]);
    if (!richText?.length) return null;
    const text=richText.map(r=>r.text).join("");
    if (!text.trim()) return null;
    const id="tex-dialect-"+i/4;
    if (row[1]==="Section") {
      section={id, type:"section", text, richText, children:[]};
      nodes.push(section);
      list=undefined;
    } else {
      if (!section) return null;
      if (!list) {
        list={id:id+"-list",type:"list",text:"",children:[]};
        section.children!.push(list);
      }
      list.children!.push({id,type:"bullet",text,richText});
    }
  }
  return nodes;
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
