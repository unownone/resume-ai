# Resume AI Learn keyword map and first 10 outlines

Status: Draft for approval (IKR-76 Phase 2, branch `learn-hub`). Do not start drafting full articles until Imon approves the selected outlines and proof plan.

## Research basis and limitations

- Data source: live web SERP observations run on 2026-12-27 across 19 queries covering all five clusters plus transactional boundary terms.
- Missing baseline: Google Search Console, PostHog organic attribution, and paid keyword-volume tools are not connected yet. All demand ratings below are qualitative estimates (`est.`: high / medium / niche) based on SERP depth, recency, and competitor investment. Zero fabricated search volumes are included.
- Market/language: English, international audience with strong tech/engineering overlap (note: current SERP sampling reflects India/global English results; validate geography with Search Console after launch).
- Voice and style rules: follows `unownone/portfolio/.agents/blog-context.md` and the `house-style` anti-slop rulebook (plain punctuation, active voice, no hype, real evidence, disclose product ownership, never claim universal ATS compatibility or direct `.docx` import).

## Cannibalization and canonical destination map

Keep search intents cleanly separated across the three `ikr.one` surfaces:

- Transactional ("free resume builder", "AI resume builder", "online resume builder"): owned by `https://resumes.ikr.one/` and `https://ikr.one/resume/` (`IKR-23`, `IKR-37`). SERP is dominated by Canva, Adobe Acrobat, Novoresume, Resume.io, Teal, FlowCV, and Enhancv. Learn articles must not target those head terms.
- Engineering deep-dives (architecture, visual regression testing, PDF/LaTeX engine benchmarks): remain canonical on `https://ikr.one/blog/` (`resume-ai-import-export`, `resume-builder-architecture`, `ai-agent-regression-gate`, `visual-regression-testing-agents`). Learn links out to them as evidence rather than rewriting or duplicating them.
- Informational + actionable artifacts (how-tos, checklists, annotated synthetic examples, parser readability experiments, AI-native workflows): owned by `https://resumes.ikr.one/learn/`.

## Live SERP observations summary (2026-12-27)

1. Cluster 1 (Fundamentals): Top results are career-site hubs (Harvard FAS, MIT CAPD, Indeed, Coursera, Novoresume) plus fresh 2026/2027 YouTube videos and recent Reddit threads (`r/ResumeTips`, `r/resumes`). Gap: "2027" guides recycle generic reverse-chronological tips without separating verified hiring evidence from speculation, and checklists are rarely downloadable/editable alongside a concrete before/after draft.
2. Cluster 2 (Experience and impact): University career centers (Columbia, Yale, Arizona, USF) plus Indeed and Resume Worded dominate bullets; newer niche blogs (DashApply, SureShortlist, ResumeHeatmap) and Reddit rank for "quantify without numbers". Gap: almost no page pairs honest non-numeric scoping with real annotated edits inside a structured resume editor. Career-gap SERPs lean heavily on Quora/Indeed generic scripts.
3. Cluster 3 (Formats and ATS): Heavily contested between Reddit debates, vendor landing pages (Microsoft Word, Resume.io, Resume Worded, Enhancv), and a fresh wave of late-2026 parser checkers (PDFCourt, LetX, Masai School, C# Corner). Gap: lots of conflicting anecdotes ("PDF breaks Taleo" vs "LaTeX is always fine"). Very few guides publish a reproducible side-by-side extraction test comparing single-column PDF, two-column PDF, Word `.docx`, and LaTeX PDF with exact commands, outputs, and honest caveats.
4. Cluster 4 (Role/stage examples): Dominated by Overleaf (9-year-old Sourabh Bajaj template), Pragmatic Engineer, Coursera, Enhancv, Novoresume, Indeed, and Wharton/Excelsior. Gap: most "example" pages are static images or gated template carousels. Rarely can a reader inspect inline annotations on why a line works and open that exact fictional resume directly in a free no-signup editor.
5. Cluster 5 (AI-native workflow): Generic "25 ChatGPT prompts" listicles (Kickresume, Careerflow, Resume.io, Coursera) and a fast-emerging MCP category (Enhancv MCP, Roleframe, MyCVBuilders, CVFAST, Resumly, Resume Matcher, JSON Resume, SoundCV). Gap: almost nobody teaches the anti-fabrication constraint (keeping edits grounded in verified career facts with block-level review and version history) or cleanly connects BYO-AI via MCP to multi-version resume management.

## Prioritized table of 10 planned guides

| Priority | Working title | Slug | Primary keyword | Intent | Page type | Cluster | Demand (est.) | Unique angle / proof artifact | Canonical URL | CTA and synthetic sample |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| P0 | How ATS resume parsers read PDF, Word, and LaTeX (tested) | `resume-pdf-vs-word-vs-latex-parsing` | `resume pdf vs word ats` | Informational / investigative | Original research + comparison | Formats & ATS | High (est.) | Reproducible test on synthetic fixtures exported as PDF, `.docx`, and LuaLaTeX PDF (plus single vs two-column trap), with exact extraction commands and caveats | `https://resumes.ikr.one/learn/resume-pdf-vs-word-vs-latex-parsing/` | Open single-column synthetic sample in editor (`sample=swe-backend-mid-level`); link to `ikr.one/blog/resume-ai-import-export/` |
| P0 | A practical resume checklist before you apply | `resume-checklist-before-applying` | `resume checklist dos and donts` | Informational / task | Checklist / linkable asset | Fundamentals | High (est.) | Actionable pass/fail pre-submit checklist covering structure, contact links, text extraction, claims, and file naming, printable and downloadable | `https://resumes.ikr.one/learn/resume-checklist-before-applying/` | Run the checklist on a sample draft in guest editor (`sample=product-designer-mid`) |
| P0 | How to write resume bullet points people remember | `write-strong-resume-bullets` | `how to write resume bullet points achievements` | Informational / how-to | Guide + before/after examples | Experience & Impact | High (est.) | Side-by-side annotated rewrites showing weak duty lines turned into specific outcome lines across engineering, design, and ops | `https://resumes.ikr.one/learn/write-strong-resume-bullets/` | Edit the before/after bullets in guest editor (`sample=product-designer-mid`) |
| P0 | How to quantify your resume without inventing numbers | `quantify-resume-without-numbers` | `how to quantify resume without numbers` | Informational / problem | How-to + worksheet | Experience & Impact | Medium (est.) | Honest framework for volume, frequency, scope, constraints, and before/after states when exact metrics are confidential or unknown | `https://resumes.ikr.one/learn/quantify-resume-without-numbers/` | Fork synthetic sample to practice rewriting bullets safely (`sample=mid-career-ops-lead`) |
| P1 | Connect your own AI to a resume editor with MCP | `bring-your-own-ai-resume-mcp` | `connect claude chatgpt mcp resume builder` | Informational / setup | Walkthrough | AI-Native Workflow | Niche-growing (est.) | Real OAuth + PKCE + scoped-permission walkthrough using `resumes.ikr.one/mcp`, template locks, and block-level review instead of blind pasting | `https://resumes.ikr.one/learn/bring-your-own-ai-resume-mcp/` | Open Agent setup guide (`ikr.one/skills/resume-ai/`) or test a sample draft |
| P1 | ChatGPT resume prompts that do not invent experience | `ai-resume-prompts-without-fabrication` | `chatgpt resume prompts without making things up` | Informational / how-to | Prompt playbook | AI-Native Workflow | High (est.) | Constrained, copyable prompts paired with a real "hallucinated vs fact-grounded" diff on a fictional resume | `https://resumes.ikr.one/learn/ai-resume-prompts-without-fabrication/` | Try the prompts against `sample=swe-backend-mid-level` in guest editor |
| P1 | Annotated software engineer resume example (open and edit) | `software-engineer-resume-example` | `software engineer resume example annotated` | Informational / example | Annotated sample | Role/Stage Examples | High (est.) | Full original fictional SWE resume with section-by-section commentary, parser check notes, and one-click guest edit (no gated image) | `https://resumes.ikr.one/learn/software-engineer-resume-example/` | Open SWE sample in editor (`sample=swe-backend-mid-level`) |
| P1 | One page vs two pages: when to split your resume | `one-page-vs-two-page-resume` | `one page vs two page resume` | Informational / decision | Comparison / explainer | Formats & ATS | High (est.) | Side-by-side synthetic 1-page vs 2-page layout renders demonstrating what gets cut, page-break traps, and decision rules by years of relevant work | `https://resumes.ikr.one/learn/one-page-vs-two-page-resume/` | Compare 1-page and 2-page layout in guest editor (`sample=mid-career-ops-lead`) |
| P2 | How to write a resume in 2027: what actually changed | `how-to-write-a-resume-2027` | `how to write a resume 2027` | Informational / overview | Dated analysis + hub starter | Fundamentals | High (est.) | Sourced, dated breakdown separating documented shifts (AI screening volume, skills-first wording, plain-text reliability) from unsupported predictions | `https://resumes.ikr.one/learn/how-to-write-a-resume-2027/` | Start from a clean single-column draft (`/resumes/new`) |
| P2 | Career switcher and mid-career resume example (with gaps) | `career-switcher-mid-career-resume-example` | `career changer resume example` | Informational / example | Annotated sample + gap guide | Role/Stage Examples | Medium (est.) | One honest reverse-chronological/hybrid fictional example showing 7 years of work, a 9-month break, and transferable project framing without hiding dates | `https://resumes.ikr.one/learn/career-switcher-mid-career-resume-example/` | Open career-switcher sample in editor (`sample=career-switcher-ops-to-pm`) |

Note on coverage: the 10 guides cover all five clusters from IKR-76 cleanly (2 per cluster). See "Considered and cut" for why "multi-resume versions", "common mistakes", and a separate "mid-career 5 to 10 years" article were folded in or held for Wave 2.

## Detailed outlines for approval

### 1. How ATS resume parsers read PDF, Word, and LaTeX (tested)

- Target query: `resume pdf vs word ats` (secondary: `how ats resume parsers read pdf latex word`).
- Editorial promise: Replace forum folklore with a reproducible reading-order test across PDF, `.docx`, and LuaLaTeX PDF exports of the same fictional resume, plus exact limits on what we cannot test.
- Outline:
  - Opening (direct answer): Modern parsers usually extract real PDF text layers fine, so layout structure and font encoding matter more than the `.pdf` vs `.docx` extension.
  - H2: What resume parsers actually extract (text stream, reading order, hyperlinks, dates, and where older Taleo-style assumptions came from).
  - H2: How we ran the test (exact synthetic fixture, Resume AI export outputs: React-PDF, Word `.docx`, LuaLaTeX PDF, plus a deliberately broken two-column layout; commands using Poppler `pdftotext` / `python-docx` so anyone can repeat it).
  - H2: Reading-order and link results side by side (table comparing single-column PDF, two-column PDF, `.docx`, and LuaLaTeX PDF on text order, contact info, hyperlink preservation, ligature/glyph extraction, and date pairing).
  - H2: When to send Word `.docx` vs PDF (agency recruiters requesting editable copies, portals asking specifically for `.docx`, direct hiring managers preferring locked layout).
  - H2: What this test cannot prove (explicit caveats: we did not test proprietary enterprise ATS internals, no universal "ATS-safe" guarantee, no direct `.docx` import in Resume AI).
  - H2: Run this 60-second check on your own file (next steps with link to guest editor).
- Proof / artifact: Reproducible experiment script + raw sanitized text diffs saved under repo fixtures before publication (listed in Gaps in Proof).
- Internal links: `resume-checklist-before-applying`, `one-page-vs-two-page-resume`, `software-engineer-resume-example`, plus external `https://ikr.one/blog/resume-ai-import-export/`.
- CTA: Open the single-column synthetic sample (`sample=swe-backend-mid-level`) and test exporting PDF, Word, and LaTeX yourself.

### 2. A practical resume checklist before you apply

- Target query: `resume checklist dos and donts`.
- Editorial promise: A short, pass/fail review sheet organized in the order a reader and parser encounter your resume, with concrete fixes instead of vague advice like "make it stand out."
- Outline:
  - Opening: Most rejected drafts fail on avoidable mechanical errors before anyone weighs your best project.
  - H2: Structure and scan order (contact details, clickable links, reverse-chronological dates, consistent section labels).
  - H2: Experience bullets and proof (action + scope + real outcome, zero invented metrics, role relevance in the top third).
  - H2: File hygiene and readability check (selectable text check, copy-paste order test, paper size consistency for A4 vs Letter, clean filename).
  - H2: Common mistakes that cost an otherwise good draft (typos in employer/role names, mismatched LinkedIn dates, bloated skill lists, stale filler).
  - H2: Printable pre-submit checklist (downloadable/printable clean HTML table/list).
- Proof / artifact: Printable/downloadable checklist artifact on the page, paired with annotated do/don't micro-examples.
- Internal links: `write-strong-resume-bullets`, `resume-pdf-vs-word-vs-latex-parsing`, `one-page-vs-two-page-resume`.
- CTA: Open `sample=product-designer-mid` in the guest editor to practice inspecting links, headings, and PDF export.

### 3. How to write resume bullet points people remember

- Target query: `how to write resume bullet points achievements`.
- Editorial promise: Concrete before/after rewrites showing why responsibility lists blur together and how naming the problem, constraint, and outcome fixes them without puffery.
- Outline:
  - Opening: Hiring managers read duties to confirm what team you sat on; they read outcomes to decide whether to call you.
  - H2: Why responsibility bullets fail (annotated examples with recruiter scan notes).
  - H2: A practical pattern: action, context, and verifiable result (not forcing every bullet to end in a percentage).
  - H2: Six before-and-after bullet rewrites (backend engineer, product designer, operations lead, each showing original, what was missing, improved version, and why).
  - H2: Cutting corporate filler words (plain verbs table: "spearheaded / leveraged / streamlined" -> concrete verb).
  - H2: Review one experience block in ten minutes (next step).
- Proof / artifact: Six synthetic annotated before/after pairs matching the live Resume AI sample documents.
- Internal links: `quantify-resume-without-numbers`, `ai-resume-prompts-without-fabrication`, `software-engineer-resume-example`.
- CTA: Open `sample=product-designer-mid` and edit the highlighted experience bullets in the live preview.

### 4. How to quantify your resume without inventing numbers

- Target query: `how to quantify resume without numbers`.
- Editorial promise: Show candidates in confidential, internal-tool, or early-career roles where real, defensible magnitude lives without rounding up fake percentages.
- Outline:
  - Opening: Telling someone to "add a metric to every bullet" when they have no analytics access pushes people to make numbers up, which falls apart in the interview.
  - H2: Why fake precision backfires in interviews (follow-up questions expose invented percentages immediately).
  - H2: Five defensible substitutes for revenue or conversion metrics (scope, frequency, volume, constraints/SLAs, before-and-after state change).
  - H2: Finding numbers you already have (ticket queues, release cadence, team size, supported clinics/offices, test coverage).
  - H2: Before-and-after examples using zero invented statistics (synthetic support, design, and internal-platform bullets).
  - H2: When a plain unquantified bullet is the honest choice (and how to make it sharp anyway).
- Proof / artifact: Annotated worksheet mapping "missing metric" situations to honest phrasing.
- Internal links: `write-strong-resume-bullets`, `ai-resume-prompts-without-fabrication`, `resume-checklist-before-applying`.
- CTA: Open `sample=mid-career-ops-lead` to replace vague placeholders with your own defensible scope.

### 5. Connect your own AI to a resume editor with MCP

- Target query: `connect claude chatgpt mcp resume builder`.
- Editorial promise: Explain what connecting an assistant over MCP changes compared to pasting text back and forth in chat, using Resume AI's real OAuth/PKCE scopes, locks, and revision checks.
- Outline:
  - Opening: Pasting your resume into a chat box drops formatting, links, and revision history. MCP lets an assistant edit the same structured draft you see in the browser.
  - H2: What MCP changes in a resume workflow (structured blocks, private forks, diff review, keeping layout untouched).
  - H2: Permissions and safety before connecting (`read` vs `write` vs separate `publish` scope, template locks vs full locks, what happens if an agent attempts an unapproved change).
  - H2: Setup steps for compatible MCP clients (Streamable HTTP endpoint `https://resumes.ikr.one/mcp`, OAuth authorization code with S256 PKCE, installing `resume-ai` / `resume-ai-import` skills).
  - H2: A practical first prompt (fork base draft, tailor using only verified experience facts, inspect private preview before publishing).
  - H2: Tradeoffs and data-handling honesty (no bundled LLM; the connected assistant's own privacy policy applies to data you authorize it to read).
- Proof / artifact: Grounded strictly in verified `docs/mcp.md`, `README.md`, and `public/llms.txt` behavior; real screenshots/flow diagram produced in Phase 4.
- Internal links: `ai-resume-prompts-without-fabrication`, `software-engineer-resume-example`, plus `https://ikr.one/skills/resume-ai/` and `https://ikr.one/blog/resume-builder-architecture/`.
- CTA: Inspect the setup guide or open `sample=swe-backend-mid-level` to see block structure before connecting an assistant.

### 6. ChatGPT resume prompts that do not invent experience

- Target query: `chatgpt resume prompts without making things up`.
- Editorial promise: Give copyable prompts that explicitly forbid fabrication, paired with real failure outputs showing what happens when you omit those constraints.
- Outline:
  - Opening: Ask a chatbot to "make my resume stronger for this job" and it will happily add skills you never touched and adjectives recruiters skim past.
  - H2: Why default resume prompts produce generic filler (missing source boundaries, keyword stuffing pressure, over-polished tone).
  - H2: The anti-fabrication rule to put in every prompt (exact fact boundary + "list gaps as questions instead of inventing claims").
  - H2: Five prompts worth reusing (bullet tightening, job-description gap check, tailoring from a master draft, cutting fluff to fit one page, plain-language tone check).
  - H2: Side-by-side output comparison (unconstrained prompt vs fact-grounded prompt on a fictional engineer draft, clearly labeled as synthetic output captured in testing).
  - H2: Managing multiple tailored versions without losing track (short practical workflow: one base resume, named role forks, keeping the exact sent PDF pinned).
- Proof / artifact: Copyable prompt blocks + real documented LLM comparison run (see Gaps in Proof).
- Internal links: `bring-your-own-ai-resume-mcp`, `quantify-resume-without-numbers`, `write-strong-resume-bullets`.
- CTA: Open `sample=swe-backend-mid-level` and test tailoring a private copy without overwriting the base draft.

### 7. Annotated software engineer resume example (open and edit)

- Target query: `software engineer resume example annotated`.
- Editorial promise: A complete, original fictional mid-level backend/systems engineer resume you can inspect line by line, see plain-text extraction results for, and open directly in a free no-signup editor.
- Outline:
  - Opening: Why looking at a static screenshot rarely tells you what to change in your own draft.
  - H2: Full fictional resume preview (clean rendered visual + structured HTML readable transcript with explicit synthetic label).
  - H2: Section-by-section annotations (header/links, why summary is optional, role framing, technical stack grouping, project/education placement).
  - H2: What changed from Draft 1 to Draft 2 (removing multi-column sidebar, replacing duty bullets with system impact, fixing date alignment).
  - H2: Parser extraction check for this sample (preview of extracted plain-text reading order).
  - H2: Adapting this layout for frontend, mobile, or junior roles (concise differences).
- Proof / artifact: Original synthetic fixture `swe-backend-mid-level` with Apache-2.0 provenance and real PDF/Word/LaTeX exports verified by Resume AI's build.
- Internal links: `resume-pdf-vs-word-vs-latex-parsing`, `write-strong-resume-bullets`, `one-page-vs-two-page-resume`.
- CTA: Primary button "Open example in editor" -> `/resumes/new?sample=swe-backend-mid-level`.

### 8. One page vs two pages: when to split your resume

- Target query: `one page vs two page resume`.
- Editorial promise: Decide page length using relevance and visual density rather than arbitrary folklore, illustrated by the same fictional resume laid out on one crowded page vs two balanced pages.
- Outline:
  - Opening: One page is a constraint for early-career clarity, not a moral law for someone with nine years of relevant engineering or operations work.
  - H2: When one page wins (0 to ~5 years, career entry, focused applications where everything important fits cleanly).
  - H2: When two pages earn their space (5 to 10+ years of relevant work, leadership scope, publications or shipped systems that would get truncated to unreadable 8pt text).
  - H2: Side-by-side layout comparison (same fictional mid-career resume squeezed onto 1 page vs cleanly spaced across 2 pages, highlighting margins, font size, and page-break orphans).
  - H2: The awkward 1.2-page problem (what to trim first vs when to expand cleanly, never shrinking font below readable limits).
  - H2: Regional CV and academic exceptions (brief factual note on UK/EU/India CVs and academic curricula vitae).
- Proof / artifact: Real rendered page images generated from `sample=mid-career-ops-lead` at 1-page vs 2-page spacing inside Resume AI.
- Internal links: `resume-checklist-before-applying`, `resume-pdf-vs-word-vs-latex-parsing`, `career-switcher-mid-career-resume-example`.
- CTA: Open `sample=mid-career-ops-lead` and inspect page fit live in the editor.

### 9. How to write a resume in 2027: what actually changed

- Target query: `how to write a resume 2027`.
- Editorial promise: A grounded, dated end-of-2026 / 2027 guide that separates documented hiring shifts from recycled listicle predictions.
- Outline:
  - Opening: Most "2027 resume guides" simply find-and-replace the year. Here is what actually differs right now and what remains durable.
  - H2: Evidence vs predictions (clear table separating sourced observations with dates, such as skills-first wording, employer scrutiny of uniform AI-written prose, and multi-format PDF reliability, from unverified predictions).
  - H2: Format defaults that still hold up (single-column reverse-chronological default, selectable text, honest dates, direct contact links).
  - H2: Building from a master set of verified facts (why maintaining one reusable experience record beats rewriting a Word file every time you apply).
  - H2: Where to use AI in 2027 (and where not to) (structure, editing, gap checks vs inventing achievements or tone homogenization).
  - H2: Start-here step-by-step sequence (links into the rest of the Learn hub).
- Proof / artifact: Primary/sourced citations (dated late 2026), explicitly distinguishing fact from opinion; updated substantively as 2027 hiring reports publish, never by mechanically bumping dates.
- Internal links: `resume-checklist-before-applying`, `ai-resume-prompts-without-fabrication`, `software-engineer-resume-example`.
- CTA: Start a clean single-column draft in Resume AI (`/resumes/new`) with no account required.

### 10. Career switcher and mid-career resume example (with gaps)

- Target query: `career changer resume example` (secondary: `mid career resume example 5 10 years`, `resume career gap switching fields`).
- Editorial promise: A realistic fictional example covering 7 years of operations work, a 9-month career break, and a pivot into product operations/PM without hiding dates in confusing functional templates.
- Outline:
  - Opening: Functional resumes that bury employment dates make recruiters suspicious and often confuse parsers. A clear reverse-chronological or light hybrid layout solves both problems.
  - H2: Full fictional career-switcher resume preview (annotated HTML + synthetic sample).
  - H2: Handling a career gap plainly (one crisp line when helpful, honest dates, no apologetic paragraph, referencing documented guidance such as Stanford GSB / relaunch best practices with verified citation).
  - H2: Translating adjacent experience without stretching titles (before/after bullets moving from ops jargon to product outcomes).
  - H2: Structuring 5 to 10 years of work (what to compress, when to group earlier roles, keeping the top third pointed at the target role).
  - H2: When to keep a separate version per role track (linking back to master experience notes).
- Proof / artifact: Original synthetic fixture `career-switcher-ops-to-pm` openable in guest editor.
- Internal links: `one-page-vs-two-page-resume`, `quantify-resume-without-numbers`, `resume-checklist-before-applying`.
- CTA: Open `sample=career-switcher-ops-to-pm` in the guest editor.

## Gaps in proof (must be gathered before drafting those posts)

1. `resume-pdf-vs-word-vs-latex-parsing`: Run a real, reproducible extraction script on synthetic Resume AI exports (single-column PDF, two-column PDF fixture, Word `.docx`, LuaLaTeX PDF) capturing exact `pdftotext` / `python-docx` reading order and hyperlink annotations. Record tool versions and limitations.
2. `ai-resume-prompts-without-fabrication`: Capture real unconstrained vs constrained LLM prompt outputs on `sample=swe-backend-mid-level` (never invent fake transcripts).
3. `one-page-vs-two-page-resume` and annotated samples: Author and verify the 3 to 4 original synthetic fixtures (`swe-backend-mid-level`, `product-designer-mid`, `mid-career-ops-lead`, `career-switcher-ops-to-pm`) in Resume AI and render real screenshots/diagrams before publishing.
4. `how-to-write-a-resume-2027`: Verify primary URLs and publication dates for any hiring-survey statistic before citing (never echo secondary blog percentages without tracing the original report).
5. Search Console baseline: Record current impressions/clicks/positions for `resumes.ikr.one` and `ikr.one/resume/` prior to launch so 30/60/90-day comparisons are real.

## Considered and cut (or deferred to Wave 2)

- "Free resume builder" / "AI resume builder" landing articles: cut from Learn because transactional intent belongs on `resumes.ikr.one/` and `ikr.one/resume/` (`IKR-23`, `IKR-37`).
- Separate "Common resume mistakes" article: folded into `resume-checklist-before-applying` because the live SERP shows heavy overlap in intent (avoiding thin duplicate lists).
- Separate "Managing multiple resume versions" article: folded briefly into `ai-resume-prompts-without-fabrication` for Wave 1; revisit as a standalone Wave 2 guide once Search Console shows impressions for multi-resume queries (`IKR-37`).
- Separate "Mid-career 5 to 10 years resume example" and "Career gap resume guide": combined into Guide 10 (`career-switcher-mid-career-resume-example`) for Wave 1 to keep quality high and scope tight; split only if Search Console shows distinct demand.
- "How Resume AI's PDF import and visual testing work": excluded because canonical articles already live on `ikr.one/blog/resume-ai-import-export/` and `ikr.one/blog/visual-regression-testing-agents/`.
- "Direct Word `.docx` import guide": cut because Resume AI does not support direct `.docx` import (uses extracted evidence JSON instead).
- Programmatic SEO role matrices (e.g., 50 near-identical job-title pages): cut to avoid thin, generic content and match IKR-76's quality bar.
