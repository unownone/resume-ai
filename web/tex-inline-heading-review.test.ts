import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareTexImport} from './tex-import-evidence.ts';
import {stageImport} from '../server/import-evidence.ts';
import {proposeTexTypography,applyTexTypography,type TexTypographySource} from './tex-typography-review.ts';
import {proposeTexEditableFlow} from './tex-flow-review.ts';
import {proposeTexInlineHeadings,applyTexInlineHeadings} from './tex-inline-heading-review.ts';
const sourceText=String.raw`\documentclass[a4paper,10pt]{article}
\usepackage{fontspec}
\usepackage{geometry}
\usepackage{xcolor}
\geometry{a4paper,top=14mm,bottom=16mm,left=15mm,right=15mm}
\setmainfont{Inter}
\setlength{\parskip}{2pt}
\definecolor{ink}{HTML}{192B3B}
\definecolor{accent}{HTML}{175B83}
\newcommand{\labelrow}[1]{\vspace{5pt}{\large\bfseries\color{ink}#1}\par\vspace{-2pt}{\color{accent}\rule{\linewidth}{0.55pt}}\vspace{1pt}\par}
\newcommand{\rolecell}[2]{\textbf{#1}\hfill\textit{#2}\par}
\begin{document}
\labelrow{Lead}
Overview\par
\noindent\begin{minipage}[t]{0.27\linewidth}
\labelrow{Left}
Source skills\par
\end{minipage}\hfill
\begin{minipage}[t]{0.69\linewidth}
\labelrow{Profile}
Prior ordinary paragraph continuing the same source line.
\labelrow{Experience}
\rolecell{Example Role}{2020--2024}
\end{minipage}
\end{document}`;
async function load(text=sourceText){
 const b=new TextEncoder().encode(text),p=await prepareTexImport({name:'main.tex',size:b.length,arrayBuffer:async()=>b.buffer});assert(p.evidence&&p.sourceTypography);
 const source:TexTypographySource={...p,evidence:p.evidence,sourceTypography:p.sourceTypography},s=stageImport(source.evidence),ty=proposeTexTypography(source,source.evidence,s.provenance,s.children,'A4');
 const styled=applyTexTypography(s.children,ty,true),base={paper:'A4' as const,...ty.margins},flowPlan=proposeTexEditableFlow(source,source.evidence,s.provenance,s.children,base),design={...base,flowPlan};
 return {source,s,styled,design,ty};
}
test('horizontal literal heading relationship has independent deferred rule and subsequent pitch, preserves distinct editable section and exact region',async()=>{
 const {source,s,styled,design,ty}=await load();assert(design.flowPlan);
 const row=source.evidence.rows.find(r=>r.runs.map(x=>x.text).join('')==='Experience')!,prev=source.evidence.rows[source.evidence.rows.indexOf(row)-1],proof=source.sourceTypography[row.sourceId];
 assert.equal(proof.inlineAfterSourceId,prev.sourceId);assert.equal(proof.baselinePitch,undefined);assert.equal(proof.divider?.baselineDistancePt,14.6701);
 assert.equal(source.sourceTypography[source.evidence.rows.at(-1)!.sourceId].baselinePitch?.distancePt,27.8955);
 const p=proposeTexInlineHeadings(source,source.evidence,s.provenance,s.children,styled,design);assert.equal(p.length,1);
 const applied=applyTexInlineHeadings(styled,p,design),heading=applied.find(n=>n.id===p[0].blockId)!;
 assert.equal(heading.inlineAfter,p[0].previousBlockId);assert.equal(heading.typography?.spaceBefore,0);assert.equal(heading.type,'section');assert.equal(heading.text,'Experience');assert.equal(heading.children?.[0].text,'Example Role');
 assert.equal(ty.dividers.find(x=>x.sourceId===row.sourceId)?.baselineDistancePt,14.6701);
 assert.equal(proposeTexInlineHeadings(source,source.evidence,s.provenance,s.children,styled,{...design,flowPlan:undefined}).length,0);
 assert.deepEqual(applyTexInlineHeadings(styled,p,{...design,marginLeft:16}),styled);
 assert.deepEqual(applyTexInlineHeadings(styled,[p[0],p[0]],design),styled);
 const changed=structuredClone(styled);changed.find(n=>n.id===p[0].blockId)!.text='Edited';assert.deepEqual(applyTexInlineHeadings(changed,p,design),changed);
 const reordered=structuredClone(styled);[reordered[2],reordered[3]]=[reordered[3],reordered[2]];assert.deepEqual(applyTexInlineHeadings(reordered,p,design),reordered);
 const edited=structuredClone(source.evidence);edited.rows[edited.rows.indexOf(edited.rows.find(r=>r.sourceId===row.sourceId)!)].runs[0].text='Changed';
 assert.equal(proposeTexInlineHeadings(source,edited,s.provenance,s.children,styled,design).length,0);
 const badRefs=structuredClone(s.provenance);badRefs[0].sourceId='stale';assert.equal(proposeTexInlineHeadings(source,source.evidence,badRefs,s.children,styled,design).length,0);
});
test('explicit paragraph/blank-line/comment, unsupported macro and local separator cannot invent horizontal heading evidence',async()=>{
 for(const replacement of [
  'Prior ordinary paragraph continuing the same source line.\\par\n',
  'Prior ordinary paragraph continuing the same source line.\n\n',
  'Prior ordinary paragraph continuing the same source line.% comment\n',
  'Prior ordinary paragraph continuing the same source line.\\quad\n',
  'Prior ordinary paragraph continuing the same source line.\\unknown{literal}\n',
  '{\\bfseries Prior ordinary paragraph continuing the same source line.}\n',
 ]){
  const {source}=await load(sourceText.replace('Prior ordinary paragraph continuing the same source line.\n',replacement));
  assert.equal(Object.values(source.sourceTypography).some(r=>r.inlineAfterSourceId!==undefined),false,replacement);
 }
 for(const bad of [sourceText.replace('\\vspace{5pt}{\\large','\\vspace{0pt}{\\large'),sourceText.replace('[t]{0.69\\linewidth}','[t][3in][c]{0.69\\linewidth}'),sourceText.replace('\\labelrow{Experience}','\\labelrow{Experience \\textit{title}}')]){
  const {source}=await load(bad);assert.equal(Object.values(source.sourceTypography).some(r=>r.inlineAfterSourceId!==undefined),false,bad);
 }
});

test("explicit historical version retains canonical source inline semantics but an unapproved alias cannot",async()=>{
 const {source,s,design,ty}=await load(sourceText.replace("setmainfont{Inter}","setmainfont{Noto Sans}"));
 const {applyExplicitTexHistoricalVersion}=await import("./historical-font-review.ts");
 const alias="Noto Sans (2.004)",effective=applyExplicitTexHistoricalVersion(ty,alias),styled=applyTexTypography(s.children,effective,true);
 const current={...design,...effective.design,flowPlan:design.flowPlan};
 assert.equal(proposeTexInlineHeadings(source,source.evidence,s.provenance,s.children,styled,current).length,0);
 assert.equal(proposeTexInlineHeadings(source,source.evidence,s.provenance,s.children,styled,current,"Noto Sans").length,0);
 const proposals=proposeTexInlineHeadings(source,source.evidence,s.provenance,s.children,styled,current,alias);
 assert.equal(proposals.length,1);
 const edited=applyTexInlineHeadings(styled,proposals,current);assert.equal(edited.find(n=>n.id===proposals[0].blockId)?.inlineAfter,proposals[0].previousBlockId);
 const wrongWeight=structuredClone(styled);wrongWeight.find(n=>n.id===proposals[0].blockId)!.typography!.weight=400;
 assert.equal(proposeTexInlineHeadings(source,source.evidence,s.provenance,s.children,wrongWeight,current,alias).length,0);
});
