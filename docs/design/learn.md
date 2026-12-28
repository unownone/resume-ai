# Resume AI Learn design study

Status: Proposal for approval (IKR-76 Phase 3, branch `learn-hub`). Review alongside the interactive HTML mockup artifact `learn_hub_mockups.html` before Phase 4 implementation.

## Design principles

- Reuse the approved **Destiny Paper** scheme from `@unownone/destiny` (version 1.5.0 at the time of this study) so moving from Learn into the Resume AI editor feels like one product, while giving articles a calm reading rhythm borrowed from `ikr.one/blogs/`.
- No card wall, no newsletter popups, no cookie banners, no signup gates for reading or guest editing.
- Keep synthetic resume paper strictly isolated from application UI chrome (matching `vite.config.ts`'s `@scope (.destiny) to (.resume-sheet)` rule and `docs/design/system.md`).

## Exact Destiny Paper tokens

Extracted verbatim from the historical Destiny 1.5.0 archive (`package/dist/style.css`):

| Token | Light (`:scope`) | Dark (`:scope.dark`) | Role |
| --- | --- | --- | --- |
| `--background` | `#faf8f1` | `#15171c` | Reading surface & main canvas |
| `--secondary` | `#ebe9e2` | `#292c33` | Recessed stage, nav rail, code/callout surfaces |
| `--foreground` | `#191a1d` | `#faf8f1` | Primary ink and headings |
| `--muted-foreground` | `#53545a` | `#c2c5ce` | Metadata, bylines, captions, supporting labels |
| `--primary` | `#184de7` | `#8faeff` | Primary actions, active links, focus outline |
| `--primary-foreground` | `#fff` | `#15171c` | Text on primary buttons |
| `--border` | `#191a1d33` | `#ffffff44` | Hairline dividers and control borders |
| `--highlight` | `#dbe3ff` | `#303d62` | Selected path step, "after" rewrite tint |
| `--destructive` | `#b42318` | `#ff9991` | "Before" issue markers, error states |
| `--signal` | `#854700` | `#ffbc54` | Caveats / methodology notes |
| `--radius` | `4px` | `4px` | Control corners (matches Destiny Paper) |

Typography:

- UI, headings, navigation, controls, TOC: `Instrument Sans` (fallback `system-ui, sans-serif`).
- Long-form article body: `Source Serif 4` (fallback `Georgia, serif`) at `19px` desktop / `17px` mobile with `1.68` line-height and `max-width: 68ch` (`720px`) reading column.
- Dates, revision counts, and diff metrics use `tabular-nums`.

## Three core views

### 1. Learn hub index (`/learn/`)

- Top header: Resume AI mark + wordmark, quiet nav (`Guides`, `Examples`, `Templates` -> `/templates`, `Open editor` -> `/`), theme toggle.
- Hero heading: concise title + one-line promise ("Free, evidence-backed resume guides and editable synthetic examples. No sign-in required.").
- Start-here learning path: compact horizontal 4-step strip (1. Structure & checklist, 2. Strong bullets, 3. Formats & parser test, 4. Tailor with AI) instead of a crowded banner.
- Filter & search bar: category pills (All, Fundamentals, Experience, Formats & ATS, Examples, AI Workflow) + compact search input. Separated by a single bottom hairline.
- Featured guide band: 2-column split (real synthetic artifact visual on left, category, title, summary, reading time, author/date, "Read guide" and "Open sample" links on right).
- Guide directory: clean 2-column editorial list separated by top hairlines (no floating bordered boxes).
- Quiet footer: links back to `resumes.ikr.one`, `ikr.one/resume/`, `ikr.one/skills/resume-ai/`, and `ikr.one/blogs/`.

### 2. Representative article (`/learn/<slug>/`)

- Breadcrumb (`Learn` -> Category -> Current guide) aligned with `BreadcrumbList` JSON-LD.
- Intro block: category label, H1 title, short deck, visible author (`Imon Kalyan Roy`), published date, updated date (when applicable), reading time.
- 3-column desktop reading grid (`200px` sticky TOC | `720px` serif prose | `210px` subtle action rail). On mobile (`<= 760px`), TOC collapses into an accessible `<details>` disclosure above the article and the CTA sits cleanly at the end of the intro or section break.
- Inline evidence widgets: annotated before/after bullet comparison block (plain "Before" / "After" with why-note) and honest caveats callout (using `--signal` accent border, never alarming red).
- End of article: sources list, 2 to 3 genuinely related guides, and one contextual CTA block ("Open this synthetic example in the editor -> creates a fresh guest draft in this tab; nothing is overwritten or uploaded").

### 3. Guest editor handoff (`/resumes/new?sample=<slug>`)

- Shows the destination experience immediately after clicking "Open example in editor" on an article.
- Quiet top banner inside the editor toolbar confirming: `Guest draft · Created from synthetic sample (no account required)`.
- Desktop 3-pane workspace matching `docs/design/editor.png`: left quiet nav rail (with unobtrusive `Learn` link distinct from private `Knowledge base`), middle structured block editor highlighting the sample bullets, right recessed paper stage displaying the authored A4/Letter resume untouched by dark mode.
- Mobile (`390px`) single-pane flow with `Edit` / `Preview` switch, persistent draft name, and `44px` minimum touch targets.
- Primary action remains `Export PDF` (plus Word `.docx` / LaTeX ZIP menu). Secondary prompt offers optional `Sign in to save`.

## Accessibility and responsive checklist

- Single `<h1>` per page, strictly ordered `H2`/`H3`, anchor links on headings.
- Minimum `44px` tap height on mobile buttons, pills, TOC summary, and nav controls.
- Visible `2px` `--primary` focus outline independent of hover.
- Skip-to-content link at top of Learn pages.
- Dark mode inverts UI surfaces cleanly while keeping `.resume-sheet` paper crisp white/authored colors.
- Zero horizontal scroll on `390px` phone, `760px` breakpoint, `1000px` tablet, and `1280px` desktop.
- Respect `prefers-reduced-motion: reduce` for surface/indicator transitions.

## Review decisions for Imon

1. Do you prefer the hub's 4-step "Start here" strip above the category filter, or below the featured guide?
2. On desktop article pages, should the contextual "Open example in editor" CTA live only in the right rail + article footer, or also inline after the first before/after example?
3. For the `WorkspaceNavigation.tsx` Learn entry, keep it in the bottom utility links (separate from private `Knowledge base`) as shown in the mockup?
4. Confirm Destiny Paper (`#faf8f1` / `#184de7`) for Learn rather than Orchid (`ikr.one/blogs/`), keeping visual continuity across `resumes.ikr.one`.
