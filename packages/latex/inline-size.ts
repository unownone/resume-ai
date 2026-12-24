// A fixed writer-owned scoped physical text size. Keep the containing
// paragraph's baseline skip; native TeX can expand its natural glyph box.
// The importer checks this literal declaration without executing macros.
export const portableInlineSizeCommand=String.raw`\newcommand{\ResumeAIRunSize}[2]{{\fontsize{#1}{\baselineskip}\selectfont\ifdim\spaceskip>0pt\setlength{\spaceskip}{\fontdimen2\font}\fi #2}}`;
export function portableInlineSizeValue(value:string):number|undefined{
 if(!/^(?:[0-9]{1,2})(?:\.[0-9]{1,4})?bp$/u.test(value))return;
 const n=Number(value.slice(0,-2));return Number.isFinite(n)&&n>=6&&n<=60?n:undefined;
}
