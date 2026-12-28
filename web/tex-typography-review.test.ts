import test from "node:test";
import assert from "node:assert/strict";
import {prepareTexImport} from "./tex-import-evidence.ts";
import {stageImport,type ImportEvidence} from "../server/import-evidence.ts";
import {proposeTexTypography,applyTexTypography,type TexTypographySource} from "./tex-typography-review.ts";
const text=String.raw`\documentclass[letterpaper,10pt]{article}
\usepackage{fontspec}
\usepackage{geometry}
\usepackage{enumitem}
\geometry{letterpaper,top=14mm,bottom=16mm,left=15mm,right=15mm}
\setmainfont{Inter}
\setlength{\parskip}{2pt}
\setlist[itemize]{leftmargin=14pt,itemsep=2pt,topsep=3pt,parsep=0pt,partopsep=0pt}
\newcommand{\labelrow}[1]{{\large\bfseries #1}\par}
\newcommand{\rolecell}[2]{\textbf{#1}\hfill\textit{#2}\par}
\begin{document}
\labelrow{Experience}
\rolecell{First Role}{2020--2024}
\begin{itemize}
\item First bullet
\item Second bullet
\end{itemize}
\rolecell{Second Role}{2024--2026}
\end{document}`;
async function parsed():Promise<TexTypographySource>{
 const b=new TextEncoder().encode(text);
 const p=await prepareTexImport({name:"source.tex",size:b.length,arrayBuffer:async()=>b.buffer});
 assert(p.evidence&&p.sourceTypography);
 return {...p,evidence:p.evidence,sourceTypography:p.sourceTypography};
}
test("reviewed exact staged TeX source retains all text with explicit row fonts/sizes/date/gap/margins",async()=>{
 const source=await parsed(),staged=stageImport(source.evidence),p=proposeTexTypography(source,source.evidence,staged.provenance,staged.children,"Letter");
 assert.equal(p.rows.length,5);assert.equal(p.gaps.length,3);
 assert(p.pitches.some(x=>x.basis==="literal-list-role-entry"&&x.distancePt===16.9365));
 assert.equal(p.date?.font,"Inter");assert.equal(p.date?.size,9.9626);assert.equal(p.date?.italic,true);
 assert.equal(p.margins?.marginTop,14);assert.equal(p.design.size,9.9626);
 const styled=applyTexTypography(staged.children,p,true);
 assert.equal(styled[0].children?.[0].dates,"2020–2024");
 assert.equal(styled[0].children?.[0].children?.[0].children?.[0].typography?.spaceBefore,4.9813);
 assert.equal(styled[0].children?.[1].typography?.spaceBefore,4.9813);
 assert.equal(styled[0].typography?.size,11.9552);
});
test("modified or moved rows, wrong paper and mixed date tokens fail closed",async()=>{
 const source=await parsed(),staged=stageImport(source.evidence);
 const altered=structuredClone(source.evidence);altered.rows[0].runs[0].text="Changed";
 assert.equal(proposeTexTypography(source,altered,staged.provenance,staged.children,"Letter").rows.length,0);
 const wrong=proposeTexTypography(source,source.evidence,staged.provenance,staged.children,"A4");
 assert.equal(wrong.margins,undefined);assert.equal(wrong.rows.length,5);
 const mixed=structuredClone(source);const dateId=source.evidence.rows.filter(r=>r.date).at(-1)!.sourceId;
 mixed.sourceTypography={...mixed.sourceTypography,[dateId]:{...mixed.sourceTypography[dateId],date:{font:"Inter",size:12,italic:true}}};
 assert.equal(proposeTexTypography(mixed,mixed.evidence,staged.provenance,staged.children,"Letter").date,undefined);
 const bad=structuredClone(staged);bad.children[0].children![0].text="Forged title";
 assert.equal(proposeTexTypography(source,source.evidence,bad.provenance,bad.children,"Letter").rows.length,0);
});

test("topskip proposal is independently bound to first display, exact staged evidence and selected declared paper",async()=>{
 const b=new TextEncoder().encode(text.replace("\\begin{document}","\\begin{document}\n{\\Huge\\bfseries Fictional Person}\\par"));
 const parsed=await prepareTexImport({name:"source.tex",size:b.length,arrayBuffer:async()=>b.buffer});assert(parsed.evidence&&parsed.sourceTypography);
 const source:TexTypographySource={...parsed,evidence:parsed.evidence,sourceTypography:parsed.sourceTypography},stage=stageImport(source.evidence);
 const p=proposeTexTypography(source,source.evidence,stage.provenance,stage.children,"Letter");
 assert.deepEqual(p.topSkip,{sourceId:source.evidence.rows[0].sourceId,blockId:stage.children[0].id,distancePt:9.9626,basis:"literal-article-first-display"});
 assert.equal(proposeTexTypography(source,source.evidence,stage.provenance,stage.children,"A4").topSkip,undefined);
 const changed=structuredClone(stage.children);changed[0].text="Changed";
 assert.equal(proposeTexTypography(source,source.evidence,stage.provenance,changed,"Letter").topSkip,undefined);
});

test("untracked verified source rows allow headings to override template tracking without changing unknown descendants",async()=>{
 const source=await parsed(),staged=stageImport(source.evidence),p=proposeTexTypography(source,source.evidence,staged.provenance,staged.children,"Letter");
 assert.equal(p.rows.find(r=>r.blockId===staged.children[0].id)?.typography.letterSpacing,0);
 assert.equal(p.pitches.filter(p=>p.basis==="literal-role-list-entry").length,1);
 const mixed=structuredClone(source),id=source.evidence.rows[2].sourceId;delete mixed.sourceTypography[id].letterSpacing;
 const q=proposeTexTypography(mixed,mixed.evidence,staged.provenance,staged.children,"Letter");
 assert.equal(q.rows.find(r=>r.blockId===staged.children[0].id)?.typography.letterSpacing,undefined);
});

test("mixed linked bullet isolates inherited heading ink only with exact marker and complete explicit glyph colors",()=>{
 const review={format:"latex" as const,rows:[{sourceId:"h",kind:"heading" as const,runs:[{text:"Source heading"}]},
 {sourceId:"b",kind:"bullet" as const,runs:[{text:"Text ",color:"#000000"},{text:"link",color:"#175b83",link:{href:"https://example.test",evidence:"explicit-source" as const}},{text:" body",color:"#000000"}]}]};
 const s=stageImport(review),source:TexTypographySource={evidence:review,sourceTypography:{h:{font:"Noto Sans",size:12,weight:700,color:"#192b3b"},b:{font:"Noto Sans",size:10,weight:400,itemize:{font:"Noto Sans",weight:400,italic:false,marker:"bullet",bodyIndentPt:14,labelGapPt:5,sizePt:10,color:"#000000"}}}};
 const p=proposeTexTypography(source,review,s.provenance,s.children,"A4"),styled=applyTexTypography(s.children,p);
 assert.equal(styled[0].typography?.color,"#192b3b");
 const child=styled[0].children?.[0].children?.[0];assert(child);assert.equal(child.typography?.color,"#000000");
 assert.deepEqual(child.richText,s.children[0].children?.[0].children?.[0].richText);
 const unknown=structuredClone(source);delete unknown.sourceTypography.b.itemize!.color;
 assert.equal(proposeTexTypography(unknown,review,s.provenance,s.children,"A4").rows.find(r=>r.sourceId==="h")?.typography.color,undefined);
 const missing:ImportEvidence=structuredClone(review);const firstRun=missing.rows[1].runs[0];assert("color" in firstRun);delete firstRun.color;
 const next=stageImport(missing),uncertain={...source,evidence:missing};
 assert.equal(proposeTexTypography(uncertain,missing,next.provenance,next.children,"A4").rows.find(r=>r.sourceId==="h")?.typography.color,undefined);
});

test('verified authored minipage justification is explicitly reviewed on ordinary visible leaves only',()=>{
 const review={format:'latex' as const,rows:[{sourceId:'h',kind:'heading' as const,runs:[{text:'Heading'}]},{sourceId:'p',kind:'paragraph' as const,runs:[{text:'Ordinary prose'}]},{sourceId:'b',kind:'bullet' as const,runs:[{text:'Ordinary item'}]}]};
 const s=stageImport(review),proof={font:'Inter',size:10,align:'justify' as const};
 const source:TexTypographySource={evidence:review,sourceTypography:{h:proof,p:proof,b:proof}};
 const p=proposeTexTypography(source,review,s.provenance,s.children,'A4');
 assert.equal(p.rows.find(r=>r.sourceId==='h')?.typography.align,undefined);
 assert.equal(p.rows.find(r=>r.sourceId==='p')?.typography.align,'justify');
 assert.equal(p.rows.find(r=>r.sourceId==='b')?.typography.align,'justify');
 const changed=structuredClone(review);changed.rows[1].runs[0].text='Changed prose';
 assert.equal(proposeTexTypography(source,changed,s.provenance,s.children,'A4').rows.length,0);
});

test("literal writer source passes browser import and reviewed editable draft projection without default font or margins",async()=>{
 const {latex}=await import("../packages/latex/index.ts");
 const original=latex({design:{font:"Inter",size:10,gap:7,margin:6,color:"#982020",align:"left",paper:"A4"},children:[
   {id:"h",type:"header",text:"Sample Person"},{id:"p",type:"paragraph",text:"Ordinary evidence"},
   {id:"s",type:"paragraph",text:"Styled evidence",style:{font:"Raleway",size:11}}]});
 // The reviewed proof comes from the actual TeX declarations, not the writer
 // profile comment (which can be modified independently of the document).
 const text=original.replace(/^% resume-ai\/design-v1.*$/m,'% resume-ai/design-v1 {"font":"False family","size":19,"margin":35}');
 const b=new TextEncoder().encode(text);
 const parsed=await prepareTexImport({name:"source.tex",size:b.length,arrayBuffer:async()=>b.buffer});
 assert(parsed.evidence&&parsed.sourceTypography);
 const source={...parsed,evidence:parsed.evidence,sourceTypography:parsed.sourceTypography};
 const stage=stageImport(source.evidence);
 const proposal=proposeTexTypography(source,source.evidence,stage.provenance,stage.children,"A4");
 const design={font:"Noto Sans",size:12,margin:20,...proposal.design,...proposal.margins,paper:"A4"};
 const children=applyTexTypography(stage.children,proposal);
 const flat=(nodes:typeof children):typeof children=>nodes.flatMap(n=>[n,...flat(n.children??[])]);
 assert.equal(design.font,"Inter");
 assert.equal(design.marginTop,6);assert.equal(design.marginRight,6);assert.equal(design.marginBottom,6);assert.equal(design.marginLeft,6);
 assert.equal(proposal.design.size,undefined,"no explicit global class size");
 const body=flat(children).find(n=>n.text==="Ordinary evidence")!;
 assert.equal(body.typography?.font,"Inter");assert.equal(body.typography?.size,10);
 const styled=flat(children).find(n=>n.text==="Styled evidence")!;
 assert.equal(styled.typography?.font,"Raleway");assert.equal(styled.typography?.size,11);
 assert.equal(body.typography?.lineHeight,undefined,"no native leading inferred");
 assert(parsed.issues.some(i=>i.message.includes("Explicit TeX typography and positioning")));
 assert.equal(proposal.pitches.length,0);
});
