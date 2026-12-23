// Measure the actual selected native glyph(s), not an arbitrary em estimate.
// Reserve an ordinary hanging first-line box only when its requested inset
// and native marker fit. Otherwise retain a visible marker and natural text.
export const portableHangingMarkerCommand=String.raw`\newsavebox{\ResumeAIMarkerBox}
\newcommand{\ResumeAIHangingBullet}[5]{%
\sbox{\ResumeAIMarkerBox}{\color[HTML]{#4}#3}%
\ifdim\dimexpr#2+\wd\ResumeAIMarkerBox\relax>#1\relax%
\PackageWarningNoLine{resume-ai}{Reviewed marker does not fit; using natural bullet flow}%
\if\relax\detokenize{#3}\relax\else\usebox{\ResumeAIMarkerBox}\space\fi%
#5%
\else%
\setlength{\hangindent}{#1}\hangafter=1\relax%
\hbox to #1{\hskip#2\usebox{\ResumeAIMarkerBox}\hfil}#5%
\fi%
}`;
export function validPortableHangingMarker(indent:string,inset:string,marker:string,color:string){
 if(!/^\d(?:\.\d{1,6})?em$/u.test(indent)||!/^\d{1,2}(?:\.\d{1,3})?bp$/u.test(inset)||!/^([•◦▪–]|[1-9]\d{0,3}\.)?$/u.test(marker)||!/^[0-9a-f]{6}$/iu.test(color))return false;
 return Number(indent.slice(0,-2))<=8&&Number(inset.slice(0,-2))<=30;
}
