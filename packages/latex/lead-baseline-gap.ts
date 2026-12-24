// Native-only reviewed relative pitch. Each editable row is a single
// literal argument. Measure both rendered line boxes including the normal
// struts and actual glyph extents, and keep native prose if either line
// does not fit. No negative space, glyph transforms, cropping or overlays.
export const portableLeadBaselineGapCommand=String.raw`\newsavebox{\ResumeAILeadPriorBox}
\newsavebox{\ResumeAILeadNextBox}
\newlength{\ResumeAILeadGap}
\newif\ifResumeAILeadGapValid
\newcommand{\ResumeAILeadGapPair}[5]{%
\par\begingroup
\sbox{\ResumeAILeadPriorBox}{#4}%
\sbox{\ResumeAILeadNextBox}{#5}%
\setlength{\ResumeAILeadGap}{\dimexpr#1-\dp\ResumeAILeadPriorBox-\ht\ResumeAILeadNextBox\relax}%
\ResumeAILeadGapValidtrue
\ifdim\wd\ResumeAILeadPriorBox>\linewidth\relax\ResumeAILeadGapValidfalse\fi
\ifdim\wd\ResumeAILeadNextBox>\linewidth\relax\ResumeAILeadGapValidfalse\fi
\ifdim\ResumeAILeadGap<0bp\relax\ResumeAILeadGapValidfalse\fi
\ifdim\ResumeAILeadGap>#2\relax\ResumeAILeadGapValidfalse\fi
\ifdim\dimexpr#2-\ResumeAILeadGap\relax>3bp\relax\ResumeAILeadGapValidfalse\fi
\ifResumeAILeadGapValid
\vspace{#3}\nointerlineskip\noindent\usebox{\ResumeAILeadPriorBox}\par
\vspace{\ResumeAILeadGap}\nointerlineskip\noindent\usebox{\ResumeAILeadNextBox}\par
\else
\PackageWarningNoLine{resume-ai}{Reviewed lead gap did not fit; using ordinary native lines}%
\vspace{#3}\nointerlineskip{#4\par}%
\vspace{#2}\nointerlineskip{#5\par}%
\fi
\endgroup
}`;

/** The importer recovers literal bodies only from this exact dialect.
 * Numeric dimensions are source-review hints, not executable input. */
export function validPortableLeadBaselineGap(pitch:string,ordinaryGap:string,priorGap:string):boolean{
 const number=(value:string,low:number,high:number)=>/^\d{1,2}(?:\.\d{1,6})?bp$/u.test(value)&&Number(value.slice(0,-2))>=low&&Number(value.slice(0,-2))<=high;
 return number(pitch,6,60)&&number(ordinaryGap,0,12)&&number(priorGap,0,80);
}
