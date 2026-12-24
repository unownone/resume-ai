// Fixed writer-owned executable layout command. Content remains in three
// literal editable arguments. Fit is checked by native TeX itself; no screen
// coordinates, font shrinking, cropping or hidden duplicate content.
export const portableFlowCommands=String.raw`\newsavebox{\ResumeAIFlowLead}
\newsavebox{\ResumeAIFlowLeft}
\newsavebox{\ResumeAIFlowRight}
\newlength{\ResumeAIFlowAvailable}
\newlength{\ResumeAIFlowLeftWidth}
\newlength{\ResumeAIFlowRightWidth}
\newlength{\ResumeAIFlowRequired}
\newcommand{\ResumeAIFlowPage}[5]{
\par
\setlength{\ResumeAIFlowAvailable}{\dimexpr\linewidth-#2\relax}
\setlength{\ResumeAIFlowLeftWidth}{#1\ResumeAIFlowAvailable}
\setlength{\ResumeAIFlowRightWidth}{\dimexpr\ResumeAIFlowAvailable-\ResumeAIFlowLeftWidth\relax}
\sbox{\ResumeAIFlowLead}{\begin{minipage}[t]{\linewidth}\vspace{0pt}#3\end{minipage}}
\sbox{\ResumeAIFlowLeft}{\begin{minipage}[t]{\ResumeAIFlowLeftWidth}\vspace{0pt}#4\end{minipage}}
\sbox{\ResumeAIFlowRight}{\begin{minipage}[t]{\ResumeAIFlowRightWidth}\vspace{0pt}#5\end{minipage}}
\setlength{\ResumeAIFlowRequired}{\dimexpr\ht\ResumeAIFlowLeft+\dp\ResumeAIFlowLeft\relax}
\ifdim\dimexpr\ht\ResumeAIFlowRight+\dp\ResumeAIFlowRight\relax>\ResumeAIFlowRequired
\setlength{\ResumeAIFlowRequired}{\dimexpr\ht\ResumeAIFlowRight+\dp\ResumeAIFlowRight\relax}
\fi
\addtolength{\ResumeAIFlowRequired}{\dimexpr\ht\ResumeAIFlowLead+\dp\ResumeAIFlowLead\relax}
\ifdim\ResumeAIFlowRequired>\dimexpr\textheight-\topskip\relax
\PackageWarningNoLine{resume-ai}{Reviewed columns overflow; using canonical single flow}
#3#4#5
\else
\nointerlineskip
\vbox{\offinterlineskip
\hbox{\usebox{\ResumeAIFlowLead}}
\hbox to \linewidth{\usebox{\ResumeAIFlowLeft}\hskip#2\usebox{\ResumeAIFlowRight}}}
\fi
}`;

// Exact signature, bounds and arguments only. The importer retains the
// editable body without expanding layout code or running user macros.
export function validPortableFlowDimensions(fraction:string,gutter:string){
 if(!/^(?:0\.\d{1,6})$/.test(fraction)||!/^\d{1,2}(?:\.\d{1,3})?bp$/.test(gutter))return false;
 const f=Number(fraction),g=Number(gutter.slice(0,-2));return f>=.2&&f<=.8&&g>=4&&g<=48;
}

// Optional panel extends the same native flow contract. Its opaque color
// covers only the natural left content and reviewed positive edge paddings;
// the fallback is the original three editable bodies, with no panel.
export const portablePanelCommands=String.raw`\newlength{\ResumeAIPanelTop}
\newlength{\ResumeAIPanelRight}
\newlength{\ResumeAIPanelBottom}
\newlength{\ResumeAIPanelLeft}
\newlength{\ResumeAIPanelInner}
\newcommand{\ResumeAIFlowSetPanelPadding}[4]{
\setlength{\ResumeAIPanelTop}{#1}
\setlength{\ResumeAIPanelRight}{#2}
\setlength{\ResumeAIPanelBottom}{#3}
\setlength{\ResumeAIPanelLeft}{#4}}
\newcommand{\ResumeAIFlowPanelPage}[7]{
\par
\begingroup
\ResumeAIFlowSetPanelPadding#4
\setlength{\ResumeAIFlowAvailable}{\dimexpr\linewidth-#2\relax}
\setlength{\ResumeAIFlowLeftWidth}{#1\ResumeAIFlowAvailable}
\setlength{\ResumeAIFlowRightWidth}{\dimexpr\ResumeAIFlowAvailable-\ResumeAIFlowLeftWidth\relax}
\setlength{\ResumeAIPanelInner}{\dimexpr\ResumeAIFlowLeftWidth-\ResumeAIPanelLeft-\ResumeAIPanelRight\relax}
\ifdim\ResumeAIPanelInner<24bp
\PackageWarningNoLine{resume-ai}{Reviewed panel width invalid; using canonical single flow}
#5#6#7
\else
\setlength{\fboxsep}{0pt}
\sbox{\ResumeAIFlowLead}{\begin{minipage}[t]{\linewidth}\vspace{0pt}#5\end{minipage}}
\sbox{\ResumeAIFlowLeft}{\begin{minipage}[t]{\ResumeAIFlowLeftWidth}\vspace{0pt}\noindent
\colorbox[HTML]{#3}{\vbox{\offinterlineskip
\vskip\ResumeAIPanelTop
\hbox{\hskip\ResumeAIPanelLeft\begin{minipage}[t]{\ResumeAIPanelInner}\vspace{0pt}#6\end{minipage}\hskip\ResumeAIPanelRight}
\vskip\ResumeAIPanelBottom}}\par\end{minipage}}
\sbox{\ResumeAIFlowRight}{\begin{minipage}[t]{\ResumeAIFlowRightWidth}\vspace{0pt}#7\end{minipage}}
\setlength{\ResumeAIFlowRequired}{\dimexpr\ht\ResumeAIFlowLeft+\dp\ResumeAIFlowLeft\relax}
\ifdim\dimexpr\ht\ResumeAIFlowRight+\dp\ResumeAIFlowRight\relax>\ResumeAIFlowRequired
\setlength{\ResumeAIFlowRequired}{\dimexpr\ht\ResumeAIFlowRight+\dp\ResumeAIFlowRight\relax}
\fi
\addtolength{\ResumeAIFlowRequired}{\dimexpr\ht\ResumeAIFlowLead+\dp\ResumeAIFlowLead\relax}
\ifdim\ResumeAIFlowRequired>\dimexpr\textheight-\topskip\relax
\PackageWarningNoLine{resume-ai}{Reviewed panel columns overflow; using canonical single flow}
#5#6#7
\else
\nointerlineskip
\vbox{\offinterlineskip
\hbox{\usebox{\ResumeAIFlowLead}}
\hbox to \linewidth{\usebox{\ResumeAIFlowLeft}\hskip#2\usebox{\ResumeAIFlowRight}}}
\fi
\fi
\endgroup
}`;

export function validPortablePanelDimensions(color:string,padding:string){
 if(!/^[0-9a-f]{6}$/iu.test(color))return false;
 const m=/^\{(\d{1,2}(?:\.\d{1,3})?)bp\}\{(\d{1,2}(?:\.\d{1,3})?)bp\}\{(\d{1,2}(?:\.\d{1,3})?)bp\}\{(\d{1,2}(?:\.\d{1,3})?)bp\}$/u.exec(padding);
 if(!m)return false;
 const [top,right,bottom,left]=m.slice(1).map(Number);
 return [top,right,bottom,left].every(n=>n>=0&&n<=24)&&right+left<=24.0000001;
}

// Geometry's native page change clears the preceding page and recalculates
// text height. Preserve the document's other three reviewed physical edges;
// no negative vspace, forced-position or fixed overlay.
export const portableTopInsetCommand=String.raw`\newcommand{\ResumeAIFlowTop}[4]{\newgeometry{top=#1,right=#2,bottom=#3,left=#4}}`;
export function validPortableTopInsets(values:readonly string[]){
 return values.length===4&&values.every(value=>/^\d{1,2}(?:\.\d{1,6})?mm$/u.test(value)&&
   Number(value.slice(0,-2))>=0&&Number(value.slice(0,-2))<=60);
}

// External panel start is normal vertical flow *outside* the painted box.
// Keep the original zero-offset writer macro compatible and reuse its exact
// native measurement/fallback contract for the additional literal argument.
export const portableOffsetPanelCommand=portablePanelCommands
 .slice(portablePanelCommands.indexOf(String.raw`\newcommand{\ResumeAIFlowPanelPage}`))
 .replace(String.raw`\ResumeAIFlowPanelPage}[7]`,String.raw`\ResumeAIFlowOffsetPanelPage}[8]`)
 .replace(/#([567])/g,(_token,n:string)=>"#"+(Number(n)+1))
 .replace(String.raw`\vspace{0pt}\noindent`+"\n"+String.raw`\colorbox`,
  String.raw`\vspace{0pt}\vspace*{#5}\noindent`+"\n"+String.raw`\colorbox`);
export function validPortablePanelStart(value:string){
 return /^\d{1,2}(?:\.\d{1,3})?bp$/u.test(value)&&Number(value.slice(0,-2))<=80;
}

// A reviewed positive right edge inset consumes physical width only in the
// column region. It does not move the lead, shrink fonts or add blank rows.
// Distinct fixed macros retain byte compatibility for older zero-inset files.
function insetCommand(source:string,name:string,args:number){
 const mark="\\newcommand{\\"+name+"}";
 return source.slice(source.indexOf(mark))
  .replace(mark+"["+args+"]","\\newcommand{\\"+name+"Inset}["+(args+1)+"]")
  .replace(String.raw`\dimexpr\linewidth-#2\relax`,String.raw`\dimexpr\linewidth-#2-#`+(args+1)+String.raw`\relax`)
  .replace(String.raw`\hskip#2\usebox{\ResumeAIFlowRight}`,String.raw`\hskip#2\usebox{\ResumeAIFlowRight}\hskip#`+(args+1));
}
export const portableFlowInsetCommand=insetCommand(portableFlowCommands,"ResumeAIFlowPage",5);
export const portablePanelInsetCommand=insetCommand(portablePanelCommands,"ResumeAIFlowPanelPage",7);
export const portableOffsetPanelInsetCommand=insetCommand(portableOffsetPanelCommand,"ResumeAIFlowOffsetPanelPage",8);
export function validPortableRightEndInset(value:string){
 return /^\d(?:\.\d{1,3})?bp$/u.test(value)&&Number(value.slice(0,-2))>0&&Number(value.slice(0,-2))<=8;
}
