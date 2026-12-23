// A reviewed fixed physical, editable ordinary horizontal glue.
export const portableInlineSpaceCommand=String.raw`\newcommand{\ResumeAIRunSpace}[1]{\hskip #1\relax}`;
export function portableInlineSpaceValue(value:string):number|undefined{
 if(!/^(?:[0-9]{1,3})(?:\.[0-9]{1,4})?bp$/u.test(value))return;
 const n=Number(value.slice(0,-2));return Number.isFinite(n)&&n>=1&&n<=120?n:undefined;
}
