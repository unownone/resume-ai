// Independently authored, layout-specific guidance. No candidate ability scores,
// hiring guarantees, copy-spun alias pages, or third-party resume examples.
type Editorial={title:string;description:string;when:string;rationale:string;steps:readonly [string,string,string];caution:string};
export const templateEditorial:Record<string,Editorial>={
 single:{
  title:"Free Single Column Resume Template | Resume AI",
  description:"Use a straightforward single-column resume with clear experience, skills and education. Preview a fictional example and download verified formats free.",
  when:"Choose Single Column when your work history is the main evidence. The ordinary top-to-bottom order is especially useful when applying across industries or submitting to a portal with unknown parsing behavior.",
  rationale:"The fictional backend engineer sample keeps employer, role, dates and accomplishment bullets in the same reading flow. The restrained rules separate sections without a sidebar competing for space.",
  steps:["Put your current or most relevant role near the top.","Replace generic duties with the system, scope and outcome you can explain in an interview.","Keep skills in a short section and move unused tools out."],
  caution:"A single column reduces reading-order complexity, but does not guarantee that a hiring system accepts or accurately parses every file. Follow the employer's requested format."
 },
 double:{
  title:"Free Double Column Resume Template | Resume AI",
  description:"Preview a two-column resume for software, product and technical experience. Separate work evidence from supporting skills before downloading free.",
  when:"Use Double Column when a reviewer needs to see substantial experience and a compact skills or education section at once, such as an engineering or product role.",
  rationale:"Alex Morgan's fictional example keeps the work narrative in the main column and supporting qualifications in the other. Dates stay by their corresponding roles instead of becoming a separate timeline.",
  steps:["Lead the main column with two recent relevant roles.","Group technical skills by what you actually used, not by a long keyword inventory.","Keep the secondary column short enough that it cannot push the narrative to another page."],
  caution:"Some resume parsers flatten columns in an unexpected order. Read the extracted text before submitting, and use Single Column when a portal asks for a simple layout."
 },
 ivy:{
  title:"Free Ivy League Resume Template | Resume AI",
  description:"A traditional serif resume for academic, graduate and formal applications. Review the editable fictional example and download available files free.",
  when:"Pick Ivy League for graduate applications, research programs or formal entry-level roles when education and careful presentation are central to the story.",
  rationale:"The sample uses traditional serif typography and a clear sequence of profile, project work, education and skills. Its visual simplicity lets specific coursework or research outcomes carry the evidence.",
  steps:["Move education or relevant academic projects up if you have limited work history.","Include project methods, responsibilities and resulting work rather than a course list.","Retain only awards, memberships or coursework relevant to the application."],
  caution:"This is an independently designed Resume AI template, not an official university form or endorsement. An academic CV may need publications, teaching and grants across additional pages."
 },
 elegant:{
  title:"Free Elegant Resume Template for Design | Resume AI",
  description:"A restrained two-column design resume with a dedicated supporting section. Use the fictional example to tailor your portfolio and experience.",
  when:"Choose Elegant when your portfolio and cross-functional project history matter as much as the list of tools you use, especially for product and design roles.",
  rationale:"The layout gives work examples the larger area while grouping supporting information in an accent panel. A fictional designer sample shows how to describe research, collaboration and outcomes without turning the page into a portfolio itself.",
  steps:["Add a real portfolio link near your contact details.","Name the specific experience problem and the change you designed or tested.","Keep the accent panel for short supporting qualifications, not essential accomplishments."],
  caution:"A visually distinctive panel may complicate some text parsers and monochrome printing. Test the exported file, and use a simpler template when a portal requires it."
 },
 classic:{
  title:"Free Classic Resume Template | Resume AI",
  description:"A conservative, compact resume for experience-led finance, operations and leadership applications. Preview a fictional example and download free.",
  when:"Choose Classic when you want a conventional document that gives recent employers, achievements and education priority over decoration. It works well when experience spans several roles.",
  rationale:"Compact serif headings and familiar section order make the fictional finance manager example easier to scan across a longer career. The design leaves room for evidence instead of a large hero photograph.",
  steps:["Start with your most recent relevant role rather than a long objective.","Separate different positions at the same employer if the responsibilities changed.","Give a short context line for financial or operational scope you can substantiate."],
  caution:"Compact does not mean squeeze everything onto one page. Add a second page if the relevant details need it, and remove work that no longer supports the target role."
 },
 timeline:{
  title:"Free Timeline Resume Template | Resume AI",
  description:"Show career progression in an ordered timeline resume. Preview a fictional operations example and use or download the validated template free.",
  when:"Use Timeline when career progression is part of your pitch, such as advancing from an associate role to a lead or changing responsibilities inside a function.",
  rationale:"The chronological markers make the order of sections apparent without forcing every role into a graphic. The sample still pairs dates and context with the actual role text.",
  steps:["Show each change in role, employer or responsibility at its actual date.","Describe the scope you owned at each step, not merely a title change.","Explain a relevant break or transition only when it helps the reader understand your next move."],
  caution:"Do not treat the timeline as an infographic that replaces selectable text. If a hiring portal requires strict reading order, compare against the one-column alternatives."
 },
 crest:{
  title:"Free Crest Resume Template | Resume AI",
  description:"A formal serif resume with quiet rules and balanced headers for finance, policy and academic work. Preview the fictional example and download free.",
  when:"Crest suits roles in which a formal written document is expected, including research, policy and finance. Choose it for established work that needs calm presentation rather than a colorful header.",
  rationale:"Its balanced header and understated section rules leave the content hierarchy intact. The policy researcher example highlights analysis and communication in an ordinary sequence.",
  steps:["Use a descriptive role label under your name, not a slogan.","Place the relevant policy, analysis or operational work first.","Identify the document, study or process your work improved and the audience it served."],
  caution:"Formal styling is not permission to use vague language. Keep the content direct, and add fields such as publications only when the application warrants them."
 },
 polished:{
  title:"Free Polished Resume Template | Resume AI",
  description:"A modern two-column resume with a panel for skills and education. Tailor the fictional program coordinator example and download verified files free.",
  when:"Polished helps candidates with a substantial main story and a short supporting inventory, for example program coordinators with certifications or designers with project tools.",
  rationale:"The separate side panel differentiates context from experience so the largest text area can stay focused on delivery. The sample groups education and skills separately from outcomes.",
  steps:["Use the main column for the programs or projects you delivered.","Reserve the supporting panel for your relevant tools, qualifications and education.","Check that the panel does not carry information needed to understand a role."],
  caution:"Columns and shaded panels may not read in the expected order in every portal. Check the actual exported document before applying."
 },
 imprint:{
  title:"Free Imprint Resume Template | Resume AI",
  description:"A serif one-column resume with discreet section markers for business and operations roles. View a fictional sample and download verified files free.",
  when:"Imprint works for business analysts and operations professionals who need to show a clear sequence of work, without the high-contrast styling of a graphic resume.",
  rationale:"Small section markers help distinguish responsibilities from education and skills while retaining one primary reading column. The sample emphasizes reporting and coordination rather than decorative charts.",
  steps:["Name the process you analyzed or owned.","Show how a report, decision or workflow changed rather than listing every tool.","Keep dates and the scope next to each role."],
  caution:"Avoid substituting tiny sections or excessive acronyms for evidence. Keep a plain-language explanation of the analysis so a non-specialist can understand it."
 },
 creative:{
  title:"Free Creative Resume Template | Resume AI",
  description:"A more visual resume template for creative and portfolio-led roles, with a bold accent and clear hierarchy. Preview the synthetic sample free.",
  when:"Choose Creative for roles where someone will deliberately inspect your visual work, such as visual design or art direction. Let the resume communicate delivery and the portfolio show the craft.",
  rationale:"The accent-led arrangement creates a visible identity area while keeping experience and qualifications separate. The sample uses a fictional design role, not an example from a real applicant.",
  steps:["Add a portfolio link that leads to finished or documented work.","Describe your own contribution, constraints and design decisions.","Use color selectively to support hierarchy rather than decorate every sentence."],
  caution:"A portrait or accent is optional and can be inappropriate for some applications or regions. Do not use visual styling to carry information that should remain readable text."
 },
 stylish:{
  title:"Free Stylish Two-Column Resume Template | Resume AI",
  description:"An economical two-column resume for marketing, customer-facing and creative applications. Preview and tailor the fictional example free.",
  when:"Use Stylish when you need a compact set of supporting skills alongside a main work history, and the audience expects a little more design than a conventional resume.",
  rationale:"The restrained side column leaves the primary experience readable while keeping education and skills distinct. The marketing specialist sample focuses on changes to workflows, not a set of decorative metrics.",
  steps:["Choose two or three campaigns or projects with specific responsibilities.","List channels and tools only when you can connect them to work.","Keep the secondary column brief so that roles have the wider reading area."],
  caution:"A narrow secondary column can wrap long qualifications. Check the preview and choose a one-column version if essential text becomes difficult to read."
 },
 modern:{
  title:"Free Modern Resume Template | Resume AI",
  description:"A contemporary two-column resume for technology and design roles. Inspect the fictional example and personalize the structure before downloading.",
  when:"Choose Modern when technical or design experience benefits from a secondary section that can be scanned independently of role history.",
  rationale:"The accent and divided columns provide a modern visual arrangement, but the main content remains ordinary resume text. A fictional UX engineer example gives a starting point for a hybrid role.",
  steps:["Start with the most relevant engineering or product work.","Group skills by capability, such as client development or accessibility.","Link to actual work samples when you have permission to share them."],
  caution:"Two-column layouts and decorative identity details can complicate extraction. Always check the resulting reading order and skip optional photos when not appropriate."
 },
 contemporary:{
  title:"Free Contemporary Resume Template | Resume AI",
  description:"A section-band resume layout for early and mid-career content or product roles. Preview the synthetic example and download validated files free.",
  when:"Contemporary is useful when short supporting qualifications and several relevant projects need clearly marked sections, without a formal serif appearance.",
  rationale:"Section bands distinguish areas of the page, directing attention to the work narrative. The fictional content strategist example uses that hierarchy to separate practical experience from tools.",
  steps:["Prioritize the content programs you personally delivered.","Add the audience or business constraint behind each result.","Keep section bands for actual sections and avoid extra labels that repeat the text."],
  caution:"Strong color bands are not intended to replace headings or readable contrast. Review the file in grayscale and use a simple layout if the employer specifies it."
 },
 "ivy-photo":{
  title:"Free Traditional Photo Resume Template | Resume AI",
  description:"A traditional serif resume with optional portrait space. See a fictional example and choose whether the format suits your application.",
  when:"Consider this variant only for applications where a professional photograph is customary or explicitly requested. It retains the conventional structure of the Ivy League layout.",
  rationale:"The layout leaves a defined identity area so an optional portrait does not interrupt the work or education narrative. The research assistant sample is fictional and does not require a real photograph.",
  steps:["Check the employer's or country's application instructions before including a portrait.","Focus the first section on the academic or professional evidence they request.","Use only a current, appropriate photo if it is needed."],
  caution:"Many employers and regions prefer resumes without photographs. Use the plain Ivy League alternative if a portrait is unnecessary or discouraged."
 },
 "ivy-logos":{
  title:"Free Ivy League Resume with Logos | Resume AI",
  description:"A traditional serif resume with room for optional organization marks. Explore the fictional research example and download verified formats.",
  when:"Choose the logo-oriented Ivy variant for a formal resume when organization identity markers genuinely improve recognition, rather than simply adding decoration.",
  rationale:"The serif layout retains a traditional reading order and optional organization markers. The fictional research associate sample demonstrates the structure without appropriating third-party logos.",
  steps:["Present organization names in text even when a mark is used.","Keep responsibilities and outcomes beneath the relevant role.","Confirm you have a right to reproduce any organization mark you add."],
  caution:"A logo is not evidence of responsibility and may not be read by parsers. Avoid unnecessary logos and prefer the standard Ivy League layout when in doubt."
 },
 "single-photo":{
  title:"Free Single Column Photo Resume | Resume AI",
  description:"A one-column resume with optional photo space for applications that request one. Preview the fictional example and download available formats.",
  when:"Use this template when an application calls for a photograph but you still want a straightforward one-column narrative.",
  rationale:"The photo area is confined to the header. The customer success example uses the remaining body for actual work and supporting qualifications instead of mixing pictures with bullets.",
  steps:["Verify that a photo is expected for this application.","Keep the image contained in the header and avoid personal details irrelevant to the role.","Lead experience with the size or type of customers you worked with."],
  caution:"Photographs are often discouraged in jurisdictions where they are not customary. The normal Single Column template is a safer neutral alternative."
 },
 "elegant-logos":{
  title:"Free Elegant Resume with Logos | Resume AI",
  description:"An elegant two-column resume with optional organization marks for design and technical leadership roles. Preview and tailor a fictional example.",
  when:"Use this version when project and organization identity matters in a direct presentation, particularly for portfolio or design leadership applications.",
  rationale:"The composed main area and side panel let work examples and supporting qualifications remain distinct. Optional marks are secondary to written role names and responsibilities.",
  steps:["Identify the projects you led and the decisions you owned.","Add a portfolio or case-study link instead of relying on graphics.","Use text organization names and only permitted marks."],
  caution:"A shaded sidebar and logos can complicate reading order. Verify the exported file and choose the simpler Elegant or Single Column template when appropriate."
 },
 "double-logos":{
  title:"Free Double Column Resume with Logos | Resume AI",
  description:"A two-column technical resume with optional organization markers. Preview a fictional platform engineer sample and tailor the supporting skills.",
  when:"Use this when supporting qualifications and organization context are valuable but your engineering or operational work still needs the largest portion of the page.",
  rationale:"The columns keep role history separate from skills and education. The optional markers provide a visual aid without being required to understand an employer.",
  steps:["Show the systems or platforms you actually worked on.","Connect each role to its dates and your concrete contribution.","Keep organization identity in text and add only marks you are authorized to use."],
  caution:"Do not assume images improve search or parsing. Review the plain extracted text, and select the ordinary Double Column or Single Column if images are unnecessary."
 },
 compact:{
  title:"Free Compact Two-Column Resume Template | Resume AI",
  description:"A space-conscious two-column resume for experienced professionals. Organize relevant experience and supporting skills without shrinking the text.",
  when:"Choose Compact when you have several relevant roles or a varied technical background and a dedicated supporting column prevents repeated lists.",
  rationale:"A denser preset groups the primary narrative and qualifications into separate areas. The engineering manager example still prioritizes a brief set of evidence rather than making every past responsibility fit.",
  steps:["Retain the most recent and target-relevant work.","Replace repeated technology lists with one grouped skills section.","Add an extra page instead of reducing text size below comfortable reading."],
  caution:"A compact format can become crowded. Check the actual PDF page count and text size before use, and switch to Single Column if extraction is unreliable."
 },
 "timeline-logos":{
  title:"Free Timeline Resume with Logos | Resume AI",
  description:"A chronological resume layout with optional organization marks for service delivery and operations roles. Preview the fictional sample free.",
  when:"Choose this timeline variant when a chronological career story and written organization identity are useful to a human reviewer.",
  rationale:"Markers distinguish periods of work while names and dates remain associated with role text. The fictional service delivery lead example keeps the career narrative independent of organization graphics.",
  steps:["Place positions in their actual order with unambiguous dates.","Describe what changed at each career step.","Use organization names as text and omit marks unless they are necessary and permitted."],
  caution:"Graphic markers cannot replace dates or written organizations. Check extraction and select the standard Timeline or a single-column alternative when necessary."
 },
 "high-performer":{
  title:"Free High Performer Resume Template | Resume AI",
  description:"A structured two-column resume with a separate skills area for evidence-led technical and operations roles. Preview the fictional example free.",
  when:"Use High Performer when you have a few strong, relevant results and a supporting skills set that should be visible without overwhelming the role narrative.",
  rationale:"The dedicated secondary column lets the main area retain accomplishment bullets. The data analyst sample demonstrates concise reporting and coordination examples.",
  steps:["Choose evidence that responds to the role's actual requirements.","For each result, state what you controlled and the scale you can verify.","Separate methods and tools from the result itself if a bullet becomes too long."],
  caution:"The template name is a design label, not a score or hiring prediction. Results should be accurate and explainable, not inflated to match a perceived level."
 },
 minimal:{
  title:"Free Minimal Resume Template | Resume AI",
  description:"A restrained resume with quiet headings and a compact supporting column. Suited to product or general roles where the work should stand out.",
  when:"Choose Minimal when the substance of your projects or responsibilities should draw attention and a short skills column helps avoid repetition.",
  rationale:"Plain headings keep the visual hierarchy quiet, while the narrower secondary area keeps qualifications grouped. A fictional product analyst example shows that design can stay simple and still convey specific work.",
  steps:["Keep the header to contact information and a precise role label.","Move supporting methods and skills to their own section.","Use clear, specific verbs and avoid decorative filler."],
  caution:"Minimal should not mean missing context. Keep enough detail to explain your scope, and verify reading order when submitting a two-column document."
 },
 "crest-projects":{
  title:"Free Crest Project Resume Template | Resume AI",
  description:"A traditional resume for students or early-career applicants who need room to emphasize projects. Preview the fictional example and tailor it free.",
  when:"Choose this Crest variant when academic, internship or independent projects are stronger evidence than a long work history.",
  rationale:"The familiar serif structure supports a project-centered narrative without inventing employment. The fictional computer science graduate sample shows how projects can carry technical evidence.",
  steps:["Name a specific project, its purpose and your own role.","Include a link to work you are allowed to share or summarize the implementation.","Keep education and meaningful skills visible near the project evidence."],
  caution:"Never present a class or personal project as paid professional work. Label it honestly and use a regular experience-led template once that better reflects your background."
 },
 "banner-left":{
  title:"Free Banner Left Resume Template | Resume AI",
  description:"A left-sided resume layout with distinct identity and supporting qualification sections. View a fictional care coordinator example and download free.",
  when:"Use Banner Left when certifications and supporting qualifications need a visible home next to the main work narrative.",
  rationale:"A distinct identity area and secondary column organize the document without requiring charts or ratings. The fictional care coordinator sample keeps written work and education separate.",
  steps:["List only current, relevant qualifications with their accurate names.","Describe the people, process or service your work supported without disclosing confidential details.","Keep essential information in readable text rather than the decorative banner."],
  caution:"A banner is a visual choice, not an official healthcare or professional form. Check the employer's required credential fields and avoid unnecessary personal information."
 },
 "left-photo":{
  title:"Free Portrait Left Resume Template | Resume AI",
  description:"A visual resume with an optional portrait and a side column. Preview a fictional client services example and check whether the layout suits your role.",
  when:"Consider Portrait Left for a direct presentation in a context where a photograph is accepted or requested, such as some portfolio or client-facing applications.",
  rationale:"The side area makes room for an optional portrait while keeping the experience narrative in its own column. The fictional sample uses written accomplishments, not visual identity as evidence.",
  steps:["Check application instructions and omit the portrait if it is not appropriate.","Keep the side column for brief qualifications and contact details.","Use the main area to describe real service improvements and responsibilities."],
  caution:"Do not include a portrait simply because the template supports it. Many hiring processes prefer a no-photo resume, and a single-column alternative may parse more predictably."
 },
 "modern-product-designer":{
  title:"Product Designer Resume Example | Resume AI",
  description:"A fictional five-year product designer resume showing B2B research, accessibility and design-system delivery. Preview the Modern layout and download free.",
  when:"This fictional Mid-career product designer example is useful if your work spans research and interaction design, and you need to demonstrate decisions alongside finished screens.",
  rationale:"The Modern two-column layout separates practical methods from project outcomes. Morgan's sample describes reducing subscription steps from seven to four, documenting component states and using participant feedback to prioritize navigation issues.",
  steps:["Name a product problem, your own role and the design constraints that shaped the outcome.","Include a meaningful usability or delivery observation with enough context for a reviewer to understand it.","Use your own portfolio link and explain how you supported implementation and accessibility."],
  caution:"The numbers and participants in this example are fictional. Replace them with your own defensible evidence; if the employer requests a plain document, choose a simpler single-column layout."
 },
 "compact-backend-engineer":{
  title:"Backend Engineer Resume Example | Resume AI",
  description:"A fictional eight-year backend engineer resume with distributed services, invoice reliability and skills. Explore Compact and download free.",
  when:"Consider this example when you have several backend roles and need to distinguish system ownership, performance work and operational reliability from a long inventory of technologies.",
  rationale:"Compact groups technical skills alongside the primary work record. Maya's fictional bullets explain idempotent invoice reconciliation, P95 latency, Kafka replay and a tested rollback drill instead of listing technology names alone.",
  steps:["Describe the service boundaries you owned and identify the reliability or data problem you solved.","Use actual latency, throughput or incident evidence with an appropriate baseline and workload.","Group technologies by category and keep supporting project details relevant to the target position."],
  caution:"Dense two-column layouts may be unsuitable for some application portals. Check reading order and avoid copying the illustrative workload or results; use a simpler style when needed."
 },
 "classic-finance-manager":{
  title:"Finance Manager Resume Example | Resume AI",
  description:"A fictional decade-long finance manager resume with planning, reporting and controls initiatives. Explore the Classic multi-page sample and download free.",
  when:"This example is for experienced finance professionals with several positions and specific initiatives to explain, especially where forecasts, controls and stakeholder responsibilities matter.",
  rationale:"Classic uses a single conventional reading column. Taylor's sample separates day-to-day finance roles from a forecast-governance refresh and a controls evidence tracker, leaving room to explain assumptions and review responsibilities.",
  steps:["Lead with the financial processes and reporting scope you genuinely owned.","Distinguish recurring responsibilities from a specific planning or controls improvement.","Keep forecast assumptions, review authority and material outcomes close to the initiative they describe."],
  caution:"A longer resume should earn its space through relevant evidence, not repeated duties. Never include confidential financial numbers or imply authority you did not have."
 },
 "ivy-graduate-researcher":{
  title:"Graduate Researcher Resume Example | Resume AI",
  description:"A fictional graduate economics researcher resume with capstone, data methods and peer mentoring. Explore Ivy League and download free.",
  when:"This example suits students or early-career researchers who have substantial academic work and want to explain methods and findings without substituting coursework for employment.",
  rationale:"Ivy League places education and research work prominently in a traditional one-column hierarchy. Its fictional capstone describes cleaning household expenditure data, comparing regression specifications and discussing uncertainty with a faculty panel.",
  steps:["State the research question and distinguish your own contribution from a group assignment.","Describe methods, dataset assumptions and limitations rather than presenting correlation as causation.","List relevant coursework or mentoring only where it provides evidence for the application."],
  caution:"This is a fictional graduate resume, not an academic publication record. Replace the dataset and findings with your own; a research CV may need citations and different sections."
 },
 "creative-marketing-specialist":{
  title:"Marketing Specialist Resume Example | Resume AI",
  description:"A fictional four-year marketing specialist resume with campaign planning, messaging tests and lifecycle work. Explore Creative and download free.",
  when:"Use this fictional role example when creative execution, campaign coordination and measurement all matter to your application and your portfolio can support the written account.",
  rationale:"Creative separates supporting skills from an experience narrative. Drew's sample describes a cross-channel launch, a controlled headline test and an onboarding email sequence, showing purpose as well as channels.",
  steps:["Name the campaign objective and the channels you personally coordinated or created.","Connect a test or content decision to a meaningful outcome with the baseline and conditions.","Link to permitted campaign work and distinguish reach from qualified leads or user actions."],
  caution:"Keep campaign figures truthful and comparable; no percentage from this fictional example is evidence of your performance. Choose a neutral style for portals that struggle with visual columns."
 },
 "executive-operations-leader":{
  title:"Operations Director Resume Example | Resume AI",
  description:"A fictional thirteen-year operations leader resume with regional delivery, workforce planning and governance. Explore Executive and download free.",
  when:"This example helps an experienced operations leader explain progression, team scope and accountable cross-functional changes, rather than relying on broad leadership adjectives.",
  rationale:"Executive uses a restrained primary reading column with clear leadership chronology. Avery's fictional sample separates service delivery roles from transformation initiatives such as regional readiness, operating review rhythms and process standardization.",
  steps:["Identify the teams, regions and service commitments that were genuinely in your remit.","Explain your decision authority, operational measures and trade-offs with finance or product partners.","Separate major transformation initiatives from routine delivery and describe the evidence of sustained change."],
  caution:"A senior title or large team size is not a score. Replace fictional numbers and regions with your actual remit, and avoid claiming ownership of outcomes delivered by others."
 }
};
export function relatedTemplateSlugs<T extends {slug:string;types:readonly string[];stages:readonly string[];layout:string;style:string;exampleOf?:string}>(current:T,all:readonly T[]):string[]{
 return all.filter(t=>t.slug!==current.slug).map(t=>({slug:t.slug,score:(t.slug===current.exampleOf||t.exampleOf===current.slug?100:0)+3*t.types.filter(v=>current.types.includes(v)).length+2*t.stages.filter(v=>current.stages.includes(v)).length+(t.layout===current.layout?1:0)+(t.style===current.style?1:0)})).filter(t=>t.score>0).sort((a,b)=>b.score-a.score||a.slug.localeCompare(b.slug)).slice(0,3).map(t=>t.slug);
}
