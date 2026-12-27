# Blog context: Resume AI Learn

Adapted from `unownone/portfolio/.agents/blog-context.md` for Resume AI Learn.

## Hub
- Name: Resume AI Learn.
- URL: https://resumes.ikr.one/learn/ (canonical article paths: `/learn/<slug>/`, categories: `/learn/category/<slug>/`).
- Niche: practical resume writing, document readability and parsing, annotated synthetic resume examples, and bringing your own AI safely via MCP.
- Goal: publish genuinely useful, evidence-backed guides that turn readers into users of the free Resume AI guest editor without paywalls, thin SEO filler, or exaggerated claims.
- Transactional boundary: "free resume builder" and "AI resume builder" belong on `https://resumes.ikr.one/` and `https://ikr.one/resume/` (`IKR-23`, `IKR-37`). Engineering deep-dives remain canonical on `https://ikr.one/blog/`.

## Audience
- Software engineers, product designers, operations leads, mid-career professionals (5 to 10 years), and career switchers.
- Practical readers who want clear reasoning, concrete before-and-after examples, and a draft they can edit right away without signing up.
- Define technical terms in plain language before using them (for example, explain what a PDF text layer or an OAuth scope does before naming it).
- English, international audience (note A4 vs Letter and regional CV differences where relevant).

## Pillars (Categories)
- Fundamentals (`fundamentals`): durable resume structure, checklists, and sourced annual shifts.
- Experience & Impact (`experience-and-impact`): strong bullet points, honest scoping without invented metrics, and career transitions.
- Formats & ATS (`formats-and-ats`): PDF vs Word vs LaTeX parsing, reading order, and page length trade-offs.
- Examples (`examples`): full annotated synthetic resumes openable directly in the guest editor.
- AI Workflow (`ai-workflow`): constrained prompts, tailoring without fabrication, multi-version habits, and bring-your-own-AI over MCP.

## Authors
- Imon Kalyan Roy: software engineer and independent product builder (`https://ikr.one/`).
- Reviewer: Imon. AI-assisted drafts require human review before publication; never invent first-person anecdotes or pretend a synthetic example came from a real job seeker.

## Experience and proof (verified public facts only)
- Resume AI (`https://resumes.ikr.one/`): free, open-source (Apache-2.0) structured resume builder and editor.
  - Guest editing runs in-memory without an account. Signing in persists private drafts.
  - Import: PDF (local text/layout evidence extraction with review), standalone `.tex`, LaTeX ZIP projects, and extracted evidence JSON.
  - Direct Word (`.docx`) import is NOT supported; use extracted evidence JSON instead.
  - Export: selectable-text PDF with clickable links (React-PDF), editable Word (`.docx`), and portable LuaLaTeX ZIP.
  - AI / MCP: no bundled LLM or subscription. Compatible assistants connect to `https://resumes.ikr.one/mcp` using Streamable HTTP and OAuth authorization code with S256 PKCE, explicit scopes (`read`, `write`, `selection`, `publish`), template locks, and full locks.
  - Related engineering articles on `ikr.one/blog/`: `/blog/resume-ai-import-export/`, `/blog/resume-builder-architecture/`, `/blog/ai-agent-regression-gate/`, `/blog/visual-regression-testing-agents/`.
- Fixtures and samples: strictly synthetic (e.g., Sam Rivera, Maya Chen). Record provenance and Apache-2.0 rights on every sample. Never use private user resumes, real emails/phones, or unlicensed third-party PDFs.
- Quantitative proof rule: never invent percentages, recruiter timing statistics, "75% rejected by ATS" myths, search volumes, or benchmark claims. Cite primary sources with dates or run a reproducible local test and publish its limits.

## Voice
Provisional profile matching `unownone/portfolio/.agents/blog-context.md`:
- Conversational, direct, calm, and practical. First person only for verified product ownership or real measured checks; second person for reader walkthroughs.
- Open with the reader's concrete problem and give the bottom line in the first 100 words.
- Explain the mechanism in ordinary language before naming the technical term.
- Mix short sentences with medium ones. Keep paragraphs to 1 to 3 sentences so mobile reading stays effortless.
- Admit limits and trade-offs plainly. Never claim universal ATS compatibility, guaranteed interviews, or a "perfect" resume score.
- Disclose product ownership whenever linking or comparing Resume AI.

## House-style anti-slop rules (enforced automatically by `scripts/lib/anti-slop.mjs`)
Zero tolerance for hard rules from `house-style/references/ai-tells.md`:
1. No em dashes or en dashes in prose or metadata. Use commas, colons, parentheses, or separate sentences.
2. Plain ASCII punctuation (straight quotes, `->` or words instead of Unicode arrows).
3. No bold-label bullet runs (`**Label:** explanation` repeated across a list).
4. No horizontal rules (`---`) inside article bodies.
5. No model metaphor buzzwords (`delve`, `tapestry`, `realm`, `synergy`, `game-changer`, `seamless`, `streamline`, `elevate`, `unleash`, `embark`, `pivotal`, `paramount`, `ever-evolving`, `groundbreaking`, `cutting-edge`, `holistic`, `foster`, `harness`, `utilize`, `moreover`, `furthermore`).
6. No stock molds ("Ultimate Guide", "Everything You Need to Know", "In today's fast-paced world", "In this post, we'll cover", "Gone are the days", "In conclusion", "To sum up", "Let's dive in", "Here's the kicker").
7. No chatbot residue or unfilled placeholders.
8. No fabrication: no fake stats, fake studies, or fake personal stories.
9. Structural hygiene: no roadmap paragraph in the intro, no "Key takeaways" recap box paired with a recap close, end on a concrete next step or caveat.
10. Metadata caps: `seoTitle` / `title` <= 60 chars, `seoDescription` / `description` <= 155 chars.

## CMS and validation
- Local-only Keystatic CMS: `npm run editor` (`127.0.0.1` only, never mounted in production).
- Source files: `content/learn/{categories,articles,samples}/*.json`.
- Build pipeline: `npm run content:learn` (`scripts/fetch-learn.mjs`) -> `vite build` -> `astro build` -> `scripts/merge-learn.mjs` -> `scripts/check-learn.mjs`.
- New articles default to `draft` and never leak into `.generated/`, `dist/learn/`, `dist/sitemap.xml`, `dist/learn/rss.xml`, `dist/llms.txt`, or the browser sample manifest.
