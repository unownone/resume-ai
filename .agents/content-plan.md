# Content plan: Resume AI Learn

Based on the live SERP audit on 2026-12-27 (19 queries across 5 clusters plus transactional boundaries), existing `ikr.one` inventory (`ikr.one/resume/`, `ikr.one/blog/resume-ai-import-export/`, `ikr.one/blog/resume-builder-architecture/`, `ikr.one/blog/ai-agent-regression-gate/`, `ikr.one/blog/visual-regression-testing-agents/`), and `resumes.ikr.one/` (currently single-URL homepage). Search Console and paid keyword-volume tools are not connected yet, so demand values are qualitative estimates marked `est.`. Full outlines and SERP notes live in [keyword-map-and-outlines.md](../docs/learn/keyword-map-and-outlines.md).

## Planned guides (Wave 1, priority order)

| Working title | Primary keyword | Intent | Page type | Pillar | Demand | Unique angle or proof | Hub link |
| --- | --- | --- | --- | --- | --- | --- | --- |
| How ATS resume parsers read PDF, Word, and LaTeX (tested) | `resume pdf vs word ats` | Informational | Comparison / research | Formats & ATS | High (est.) | Reproducible test on synthetic PDF, `.docx`, LuaLaTeX PDF, and 2-column trap | `/learn/category/formats-and-ats/` |
| A practical resume checklist before you apply | `resume checklist dos and donts` | Informational | Checklist | Fundamentals | High (est.) | Printable pass/fail pre-submit sheet paired with synthetic examples | `/learn/category/fundamentals/` |
| How to write resume bullet points people remember | `how to write resume bullet points achievements` | Informational | How-to | Experience & Impact | High (est.) | Six annotated before/after rewrites openable in guest editor | `/learn/category/experience-and-impact/` |
| How to quantify your resume without inventing numbers | `how to quantify resume without numbers` | Informational | How-to | Experience & Impact | Medium (est.) | Honest scope/frequency/volume substitutes with no fake metrics | `/learn/category/experience-and-impact/` |
| Connect your own AI to a resume editor with MCP | `connect claude chatgpt mcp resume builder` | Informational | How-to | AI-Native Workflow | Growing (est.) | Real OAuth/PKCE, scopes, locks, and block-level review walkthrough | `/learn/category/ai-workflow/` |
| ChatGPT resume prompts that do not invent experience | `chatgpt resume prompts without making things up` | Informational | List / playbook | AI-Native Workflow | High (est.) | Constrained copyable prompts with real fact-grounded vs hallucinated diff | `/learn/category/ai-workflow/` |
| Annotated software engineer resume example (open and edit) | `software engineer resume example annotated` | Informational | Annotated example | Role Examples | High (est.) | Original synthetic SWE resume with inline notes and one-click guest edit | `/learn/category/examples/` |
| One page vs two pages: when to split your resume | `one page vs two page resume` | Informational | Comparison | Formats & ATS | High (est.) | Same fictional resume rendered at 1-page vs 2-page spacing | `/learn/category/formats-and-ats/` |
| How to write a resume in 2027: what actually changed | `how to write a resume 2027` | Informational | Explainer / analysis | Fundamentals | High (est.) | Sourced, dated separation of real hiring shifts vs predictions | `/learn/category/fundamentals/` |
| Career switcher and mid-career resume example (with gaps) | `career changer resume example` | Informational | Annotated example | Role Examples | Medium (est.) | Synthetic 7-year history with 9-month break in honest reverse-chronological/hybrid form | `/learn/category/examples/` |

## Refresh instead

- `https://resumes.ikr.one/` and `https://ikr.one/resume/`: keep as transactional landing pages and add a quiet link to `/learn/` once published (`IKR-23`, `IKR-37`).
- `https://ikr.one/blog/resume-ai-import-export/`: leave canonical on `ikr.one`; link to it from the Formats & ATS guides instead of duplicating engineering depth on Learn.

## Merge

- No existing Learn pages yet (greenfield hub). Avoid future overlap by keeping "common mistakes" inside the checklist guide and "career gap" + "mid-career" together inside the career-switcher example for Wave 1.

## Gaps in proof

- Reproducible parser reading-order test outputs (`pdftotext`, `python-docx`, LuaLaTeX PDF, 2-column fixture) on synthetic data.
- Captured unconstrained vs fact-grounded LLM prompt comparison on `swe-backend-mid-level`.
- 4 authored and rendered synthetic fixtures (`swe-backend-mid-level`, `product-designer-mid`, `mid-career-ops-lead`, `career-switcher-ops-to-pm`).
- Primary citations and publication dates for any 2027 hiring-trend figures.
- Google Search Console baseline export prior to launch.

## Considered and cut

- "Free resume builder" / "AI resume builder" guide: transactional intent belongs on product landing pages (`IKR-23`, `IKR-37`).
- Standalone "Common resume mistakes" article: same intent as `resume-checklist-before-applying`.
- Standalone "Managing multiple resume versions" guide: folded into the AI prompts guide for Wave 1; revisit if Search Console shows demand.
- Duplicate import/export engineering guides: already canonical on `ikr.one/blog/`.
- Direct `.docx` import guide: unsupported feature in Resume AI.
- Programmatic per-role template-text pages: thin content with no unique proof.
