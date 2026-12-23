// Try ordinary non-discretionary word breaks first at TeX's current
// acceptable tolerance, matching the editor's whole-word preference.
// On failure TeX still has its normal language hyphenation/fallback passes.
// The fixed declaration carries no user-supplied executable content.
export const portableWholeWordFlowCommand=String.raw`\newcommand{\ResumeAIPreferWholeWords}{\pretolerance=\tolerance\relax}`;
