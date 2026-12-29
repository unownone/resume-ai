import { layoutPresets, layouts } from "./index.ts";
import type { ResumeDesign, ResumeNode } from "../domain/types.ts";
import approvedExamples from "./rich-examples.json" with { type: "json" };

export const templateStages = ["Student", "Early career", "Mid-career", "Experienced", "Leadership"] as const;
export const templateTypes = ["General", "Technology", "Product & design", "Finance & operations", "Academic"] as const;
export const templateLayouts = ["One column", "Two columns"] as const;
export const templateStyles = ["Minimal", "Traditional", "Modern", "Visual"] as const;
type Stage = typeof templateStages[number];
type Use = typeof templateTypes[number];
type Style = typeof templateStyles[number];
type Candidate = {
  id: string; title: string; description: string; stages: readonly Stage[]; types: readonly Use[]; style: Style; role: string; name: string;
};
const candidates: Candidate[] = [
  {id:"single", title:"Single Column", description:"A straightforward, readable layout for most applications.", stages:["Early career","Mid-career"],types:["General","Technology"],style:"Minimal",role:"Backend engineer",name:"Maya Chen"},
  {id:"double", title:"Double Column", description:"Keep your core experience visible alongside skills and tools.", stages:["Mid-career","Experienced"],types:["Technology","Product & design"],style:"Modern",role:"Software engineer",name:"Alex Morgan"},
  {id:"ivy", title:"Ivy League", description:"A traditional serif layout for academic and formal applications.", stages:["Student","Early career"],types:["Academic","Finance & operations"],style:"Traditional",role:"Economics graduate",name:"Jordan Lee"},
  {id:"elegant", title:"Elegant", description:"A restrained visual hierarchy for portfolio-driven roles.", stages:["Mid-career","Experienced"],types:["Product & design"],style:"Modern",role:"Product designer",name:"Sam Rivera"},
  {id:"classic", title:"Classic", description:"A compact conventional format for experience-led resumes.", stages:["Experienced","Leadership"],types:["Finance & operations","General"],style:"Traditional",role:"Finance manager",name:"Taylor Brooks"},
  {id:"timeline", title:"Timeline", description:"Make career progression clear with a continuous chronological layout.", stages:["Mid-career","Leadership"],types:["General","Finance & operations"],style:"Modern",role:"Operations manager",name:"Avery Wilson"},
  {id:"crest", title:"Crest", description:"Serif typography and understated rules for formal applications.", stages:["Experienced","Leadership"],types:["Academic","Finance & operations"],style:"Traditional",role:"Policy researcher",name:"Riley Lane"},
  {id:"polished", title:"Polished", description:"A structured side column for skills, education and qualifications.", stages:["Early career","Mid-career"],types:["General","Product & design"],style:"Modern",role:"Program coordinator",name:"Parker Reed"},
  {id:"imprint", title:"Imprint", description:"A traditional reading order with discreet section markers.", stages:["Mid-career","Experienced"],types:["Finance & operations","General"],style:"Traditional",role:"Business analyst",name:"Jamie Quinn"},
  {id:"creative", title:"Creative", description:"A bold accent and clear hierarchy for portfolio-heavy work.", stages:["Early career","Mid-career"],types:["Product & design"],style:"Visual",role:"Visual designer",name:"Cameron Blake"},
  {id:"stylish", title:"Stylish", description:"An economical side column that keeps the main experience easy to scan.", stages:["Early career","Mid-career"],types:["General","Product & design"],style:"Modern",role:"Marketing specialist",name:"Drew Ellis"},
  {id:"modern", title:"Modern", description:"A contemporary arrangement with room for a focused skills section.", stages:["Mid-career","Experienced"],types:["Technology","Product & design"],style:"Visual",role:"UX engineer",name:"Morgan James"},
  {id:"contemporary", title:"Contemporary", description:"Section bands distinguish qualifications from career history.", stages:["Early career","Mid-career"],types:["General","Product & design"],style:"Visual",role:"Content strategist",name:"Robin Hart"},
  {id:"ivyPhoto", title:"Ivy League with Photo", description:"Classic serif hierarchy with an optional portrait area.", stages:["Student","Early career"],types:["Academic","General"],style:"Traditional",role:"Research assistant",name:"Casey Lin"},
  {id:"ivyLogos", title:"Ivy League with Logos", description:"A classic presentation designed for credentials and organization marks.", stages:["Mid-career","Experienced"],types:["Academic","Finance & operations"],style:"Traditional",role:"Research associate",name:"Sydney Hall"},
  {id:"singlePhoto", title:"Single Column with Photo", description:"A clear one-column format with an optional portrait.", stages:["Early career","Mid-career"],types:["General"],style:"Minimal",role:"Customer success specialist",name:"Blair Chen"},
  {id:"elegantLogos", title:"Elegant with Logos", description:"A composed side column and room for relevant organization marks.", stages:["Mid-career","Experienced"],types:["Product & design","Technology"],style:"Visual",role:"Design lead",name:"Charlie Park"},
  {id:"doubleLogos", title:"Double Column with Logos", description:"Two columns separate delivery history and supporting qualifications.", stages:["Mid-career","Experienced"],types:["Technology","Finance & operations"],style:"Modern",role:"Platform engineer",name:"Harper Ames"},
  {id:"compact", title:"Compact", description:"A space-conscious two-column format for a varied background.", stages:["Experienced","Leadership"],types:["Technology","General"],style:"Minimal",role:"Engineering manager",name:"Emery Ford"},
  {id:"timelineLogos", title:"Timeline with Logos", description:"A chronological layout with optional visual identity markers.", stages:["Mid-career","Experienced"],types:["General","Finance & operations"],style:"Visual",role:"Service delivery lead",name:"Reese Stone"},
  {id:"highPerformer", title:"High Performer", description:"A dedicated skills column supports concise evidence of results.", stages:["Mid-career","Experienced"],types:["Technology","Finance & operations"],style:"Modern",role:"Data analyst",name:"Hayden Cruz"},
  {id:"minimal", title:"Minimal", description:"Quiet headings and a compact secondary column keep content in focus.", stages:["Early career","Mid-career"],types:["Product & design","General"],style:"Minimal",role:"Product analyst",name:"River Shaw"},
  {id:"crestProjects", title:"Crest with Projects", description:"A classic structure with room to emphasize relevant projects.", stages:["Student","Early career"],types:["Academic","Technology"],style:"Traditional",role:"Computer science graduate",name:"Rowan Bell"},
  {id:"healthcare", title:"Banner Left", description:"A left-side layout with prominent identity and credential sections.", stages:["Early career","Mid-career"],types:["General"],style:"Visual",role:"Care coordinator",name:"Sage Miller"},
  {id:"esthetician", title:"Portrait Left", description:"A visual side column for roles where a portrait is appropriate.", stages:["Early career","Mid-career"],types:["General","Product & design"],style:"Visual",role:"Client services specialist",name:"Kendall Roy"},
];
function slug(id:string){return id.replace(/[A-Z]/gu,s=>"-"+s.toLowerCase());}
function sampleNodes(c: Candidate): ResumeNode[] {
  const n = (id:string,type:ResumeNode["type"],text:string,more:Partial<ResumeNode>={}):ResumeNode=>({
    id,type,text,
    // Single Column uses openly available regular and bold faces and explicit
    // ink, so Word and TeX can reuse its authored visual design rather than
    // silently substituting the UI renderer's intermediate weights.
    ...(c.id==="single"?{typography:{
      weight:["header","subtitle","section","role"].includes(type)?700:400,
      color:["section","subtitle","experience"].includes(type)?layouts[c.id].color:type==="contact"?"#455b57":"#172c29",
    }}:{}),...more
  });
  const student = c.stages.includes("Student");
  // Author section case explicitly to match the selected template style across formats.
  const heading=(text:string)=>["classic","line"].includes(layouts[c.id].heading??"")?text:text.toUpperCase();
  const prof = c.types.includes("Technology")
    ? ["Built reliable services with clear operational visibility.","Improved API response time by 18% after profiling redundant queries.","Documented service runbooks and automated regression checks across three workflows."]
    : c.types.includes("Product & design")
    ? ["Designed and measured inclusive product experiences.","Simplified a customer intake workflow, reducing completion time by 20%.","Partnered with engineering to build reusable interface patterns tested with 12 participants."]
    : c.types.includes("Finance & operations")
    ? ["Improved operational reporting and cross-team coordination.","Standardized reporting across six teams, cutting weekly manual work by four hours.","Documented controls and reconciled monthly records with a consistent review process."]
    : c.types.includes("Academic")
    ? ["Combined analysis, writing and clear presentation of evidence.","Reviewed a synthetic dataset and summarized findings in a reproducible report.","Presented results to a peer group and incorporated structured feedback."]
    : ["Delivered practical improvements to cross-functional workflows.","Organized recurring work across four teams, reducing repeated handoffs.","Created reusable documentation and tracked customer feedback to resolve recurring issues."];
  return [
    n("header","header",c.id==="double"?c.name.toUpperCase():c.name,{children:[
      n("subtitle","subtitle",c.role),
      n("contact","contact","City, Country · name@example.com · Portfolio",{richText:[{text:"City, Country · name@example.com · "},{text:"Portfolio",href:"https://example.com/portfolio"}]}),
    ]}),
    n("profile","section",heading("Profile"),{children:[n("profile-1","paragraph",prof[0])]}),
    n("experience","section",heading(student?"Projects":"Experience"),{children:[
      n("role-1","role",student?"Research project, Northbridge":c.role+", Alder Studio",{dates:student?"2023 – 2024":"2022 – Present"}),
      n("impact-1","bullet",prof[1]),
      n("impact-2","bullet",prof[2]),
      n("role-2","role",student?"Peer mentor, Northbridge":"Associate, Wren Co.",{dates:student?"2022 – 2023":"2019 – 2022"}),
      n("impact-3","bullet","Coordinated project tasks, recorded decisions and presented progress to a small team."),
    ]}),
    n("education","section",heading("Education"),{children:[
      n("degree","role",student?"Bachelor's degree (candidate)":"Bachelor's degree",{dates:student?"2021 – 2025":"2015 – 2019"}),
      n("school","paragraph","Northbridge University"),
    ]}),
    n("skills","section",heading("Skills"),{children:[n("skills-1","paragraph",c.types.includes("Technology")?"APIs · Testing · Observability · SQL · Documentation":c.types.includes("Product & design")?"Research · Prototyping · Design systems · Accessibility":"Analysis · Communication · Documentation · Project delivery")]}),
  ];
}
export type PublicTemplateCandidate = {
  slug: string; title:string; description:string; stages:readonly Stage[]; types:readonly Use[]; layout:typeof templateLayouts[number]; style:Style; design:ResumeDesign; children:ResumeNode[]; roleLabel:string; draftName:string; provenance:string; rights:string;
  /** Authored role example of an existing style or editor preset, not a new family. */
  exampleOf?:string; expectedPages?:number;
};
export const publicTemplateStyles: PublicTemplateCandidate[] = candidates.map(c=>{
  const preset=layoutPresets.find(p=>p.id==="preset-"+c.id);
  if(!preset) throw new Error("Unknown public template preset "+c.id);
  return {
    slug:slug(c.title==="Banner Left"?"bannerLeft":c.title==="Portrait Left"?"leftPhoto":c.id),title:c.title,description:c.description,
    stages:c.stages,types:c.types,style:c.style,layout:layouts[c.id].side?"Two columns":"One column",
    design:{...structuredClone(preset.design),...(c.id==="single"?{typography:{date:{color:"#455b57",italic:true}}}:{})},children:sampleNodes(c),roleLabel:c.name+" · "+c.role,draftName:c.title+" (sample)",
    provenance:"Fictional example authored for Resume AI; no private resume data.",rights:"Apache-2.0 synthetic example",
  };
});
type ApprovedExample=Omit<PublicTemplateCandidate,"layout"|"draftName"|"exampleOf">&{parentStyle:string;expectedPages:number};
// Owner-approved fictional content is held independently from the 25 original
// structural samples. Their object identity and digests remain unchanged.
export const publicTemplateExamples:PublicTemplateCandidate[]=(approvedExamples as unknown as ApprovedExample[]).map(({parentStyle,...example})=>{
  const layout=example.design.layout;
  if(!layout||!layouts[layout]||!Number.isInteger(example.expectedPages)||example.expectedPages<1||!publicTemplateStyles.some(c=>c.slug===parentStyle)&&!layoutPresets.some(p=>p.id==="preset-"+parentStyle))
    throw Error("Invalid approved fictional template example "+example.slug);
  return {...example,exampleOf:parentStyle,layout:layouts[layout].side?"Two columns":"One column",draftName:example.title+" (fictional example)"};
});
export const publicTemplateCandidates=[...publicTemplateStyles,...publicTemplateExamples];
export function candidateForSlug(slug:string|undefined) { return publicTemplateCandidates.find(c=>c.slug===slug); }
export const templateFacets = [
  {key:"stages",label:"Experience",values:templateStages},
  {key:"types",label:"Resume type",values:templateTypes},
  {key:"layout",label:"Layout",values:templateLayouts},
  {key:"style",label:"Style",values:templateStyles},
] as const;
export function filterPublicTemplates<T extends PublicTemplateCandidate>(items:readonly T[],query:string,selected:readonly string[]):T[] {
  const normalized=query.trim().toLocaleLowerCase("en");
  return items.filter(t=>[t.title,t.description,t.layout,t.style,t.roleLabel,...t.stages,...t.types].join(" ").toLocaleLowerCase("en").includes(normalized)
    &&templateFacets.every(f=>{
      const active=f.values.filter(v=>selected.includes(v));
      const vals=Array.isArray(t[f.key])?t[f.key]:[t[f.key]];
      return !active.length||active.some(v=>(vals as readonly string[]).includes(v));
    }));
}
