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
