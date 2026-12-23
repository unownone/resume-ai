// Literal editable writer semantics. Plain unlinked details can be restored
// by the existing bounded separate-cell evidence. Styled or linked details
// retain all visible content as inline runs on reimport; no hidden payload.
export const portablePlainDetailCommand=String.raw`\newcommand{\ResumeAIPlainTrailingDetail}[2]{#1\hfill {#2}}`;
export const portableStyledDetailCommand=String.raw`\newcommand{\ResumeAIStyledTrailingDetail}[2]{#1\hfill {#2}}`;
