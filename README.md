<p align="center">
  <img src="public/logo.svg" alt="Resume AI logo" width="76" height="76">
</p>

<h1 align="center">Resume AI</h1>
<p align="center"><strong>Your resume, your design, your AI.</strong></p>
<p align="center">
  A free, open-source resume builder and editor with native MCP integration.<br>
  Import an existing resume, refine every detail, build role-specific versions, and export or share the result.
</p>
<p align="center">
  <a href="https://resumes.ikr.one/"><strong>Open Resume AI</strong></a> ·
  <a href="https://ikr.one/resume/">Product overview</a> ·
  <a href="https://ikr.one/skills/resume-ai/">Agent setup</a> ·
  <a href="LICENSE">Apache-2.0</a>
</p>

## First run and private feedback

The approved contextual workspace keeps import, templates, blank creation and agent setup on the empty dashboard. **Try the demo** opens a disposable fictional example. Skip hides the guide on this browser. **Show guide** restores it. The next milestone is implementation review before rollout.

**Help & feedback** offers an anonymous rating and an optional note, both delivered to PostHog. See [delivery and triage](docs/engineering/private-feedback.md).

## Why Resume AI?

A resume should outlive the editor that created it. Resume AI keeps your experience, document design and versions together without forcing you into a particular AI subscription or a single export format.

- **Guest editing only, not AI evaluation.** Create, import, edit and export a temporary browser draft without an account. All Jev evaluation requires sign-in and an explicitly saved private draft; it is not part of the no-account editor. Sign in to keep a persistent workspace or connect an agent.
- **Bring your own AI.** Connect your preferred MCP-capable assistant to the same workspace you edit yourself. No bundled LLM, model subscription or API key is required for manual editing.
- **Edit the document, not a screenshot.** Sections, employers, roles, dates, bullets and rich-text runs form a structured document. Rearrange content, adjust fonts and page geometry, preserve links and inspect the paginated preview.
- **One resume, many versions.** Organize drafts into folders, reuse verified career facts, fork variants for different roles and inspect history. Template and resume locks let owners protect what an agent may change.
- **Take your work with you.** Download a selectable-text PDF, editable Word document or portable LaTeX project. Sharing is a separate, explicit decision: publish a specific version on a public link and revoke or replace it later.

![Resume AI desktop editor design study](docs/design/editor.png)

*Desktop editor design study. The app is responsive, with compact editing controls and a mobile preview.*

## Organize tailored resumes

Choose **Select** on the dashboard, then select individual rows or all matching unlocked resumes (up to 100 per action). Archive hides them from the active list and folder counts. The built-in **Archive** remembers the original folder and supports restore or confirmed permanent deletion. Archiving leaves public links active. Unpublish before deleting.

New drafts created or forked through MCP get an **AI** label. Use **AI only** to find them or **Tag as AI** and **Remove AI tag** to correct older drafts. Existing resumes are never classified from their contents. Guest changes last only for the guest session.

## Free downloadable templates

Browse the [public template library](https://resumes.ikr.one/templates/) by experience, resume type, layout and style. Every published sample has verified direct downloads, fictional content and a temporary editor link (AI review requires sign-in). See the [template release process](docs/engineering/public-template-library.md) for the strict artifact and search-quality gates.

## From an existing resume to your next application

1. **Create or import.** Start from a template or drop an existing PDF, TeX file, ZIP project or extracted evidence JSON into the workspace.
2. **Review the reconstruction.** Inspect the extracted content, hierarchy, typography, links and suggested substitutions before creating a draft. Keep the original untouched.
3. **Refine and tailor.** Edit directly or ask a connected agent to make a private variation using your verified experience. Compare revisions and review suggestions.
4. **Export or share.** Choose the format, paper size and content you need. Save your changes when signed in; publish separately only when you intend to share a public version.

<details>
<summary>Mobile editing design study</summary>

![Mobile library, quick edit and MCP preview design study](docs/design/companion.png)

</details>

### Supported formats

| Format | Import | Export |
| --- | --- | --- |
| PDF | Local text and layout evidence extraction, automatic structuring for clear single-column layouts, with review | Paginated, selectable-text PDF with clickable links; no system print dialog |
| LaTeX | Supported standalone `.tex` and local ZIP projects; review missing assets or unsupported structures | Editable LuaLaTeX ZIP with optional supported assets and redistributable font files |
| Word | Import via extracted evidence JSON (not direct .docx upload) | Editable `.docx` |
| Evidence JSON | Structured, source-backed row and formatting evidence | Use MCP for structured draft access |

The approved IKR-85 import review groups repeated source notices by cause, separates font availability from layout limitations, and exposes individual source occurrences and explicit reconstruction choices. The candidate preview and final acknowledgement remain separate from the source. Source typography and rendering fidelity improvements are a separate milestone.

Import is reconstruction, not a lossless conversion guarantee. Image-only, encrypted or malformed PDF files are not accepted as successful imports; perform OCR separately where necessary. Uploaded TeX is parsed, not executed. Native Word and TeX rendering can differ depending on fonts, layout and renderer. See the [fidelity workflow](docs/engineering/pdf-fidelity.md) for how those differences are measured.

## Bring your own AI with MCP

Connect an assistant that supports **Streamable HTTP and OAuth** to the hosted server:

```text
https://resumes.ikr.one/mcp
```

1. Add the server in your MCP client, then complete the browser consent flow (OAuth authorization code with S256 PKCE).
2. Start with read access. Grant write access for private draft changes only when needed; publication is a separate scope.
3. Install the [Resume AI agent skills](https://ikr.one/skills/resume-ai/) for faithful importing, tailoring and evidence-backed review. The read-scoped `skill_registry` tool also provides the setup guide and versioned skill paths.

A typical request to your connected assistant:

> Fork my base resume for this role. Use only claims supported by my existing career evidence, keep the layout and link targets intact, and show me the private preview for review before publishing anything.

The MCP and browser editor share the same structured draft operations. Agents can discover the workspace, fork drafts, propose scoped block edits, verify an exact revision, obtain previews and export editable LaTeX or Word files. Owners can review changes, revoke grants, and set locks that agents cannot remove.

- [General agent skill](skills/resume-ai/SKILL.md)
- [Faithful import skill](skills/resume-ai-import/SKILL.md)
- [Resume review skill](skills/resume-ai-review/SKILL.md): exact-revision quality and job-match evidence, optional job match and conditional hosted credits. The skill is available from this repository; the existing hosted evaluator remains disabled.
- [MCP contract and authentication](docs/mcp.md)

No resume data needs to pass through a separate skills registry. Once you authorize an external assistant, its own data-handling rules apply to the data you choose to give it.

## Built to keep your work under your control

- Guest workspaces are in-memory. Signed-in drafts persist privately; web editing uses an explicit save, while authorized MCP draft writes save immediately. Stale writes are rejected rather than silently overwriting newer revisions.
- A private fork is independent of its source. Publishing pins an approved revision; later draft changes stay private until you publish again.
- Private exports are generated locally, without uploading the PDF. New publications store the exact published PDF for delivery; replacing or revoking the publication invalidates access to the old artifact through the service (not copies already downloaded).
- A template lock preserves the structure, presentation, marks and link targets while allowing wording changes. A full lock permits reads and private PDF exports but blocks mutations, forks and public-link changes. Only an owner using the editor can change the lock.

Read the [security policy](SECURITY.md) and [published PDF design](docs/engineering/published-pdf.md).

## Development

**Stack:** TypeScript, React, Vite, Redux, [Destiny UI](https://github.com/unownone/destiny), PDF.js, React-PDF, MCP SDK, Firebase Auth, Cloudflare Workers and D1. The isolated local demo uses SQLite.

Use Node.js 24 and npm. This repository uses Git's SHA-256 object format, so use a compatible Git client.

```sh
git clone https://github.com/unownone/resume-ai.git
cd resume-ai
npm ci
npm run dev
```

Open the loopback URL printed by Vite. The local development server uses a shared fictional account and `local.sqlite`; keep it on localhost and never use real candidate data in this mode. Set `RESUME_DB` to an isolated SQLite file for a fresh demo.

The lockfile pins and verifies the public npm Destiny package; no registry credentials are needed. UI theme styles are scoped separately from document typography and printed pages.

<details>
<summary>Deploy your own instance</summary>

Use your own Firebase project (Google sign-in enabled and your deployment domain authorized), Cloudflare D1 database, and approved deployment credentials. Set `VITE_FIREBASE_CONFIG` to the public Firebase web configuration at build time and match `FIREBASE_PROJECT` in `wrangler.jsonc`. Confirm the D1 binding and database ID before deploying; schema changes to existing tables require migrations. Do not expose the development sign-in.

```sh
npm run build
npx wrangler deploy --dry-run
npm run deploy
```

For configuration details, see [Firebase auth](docs/firebase-auth.md), [security](SECURITY.md), and [engineering plan](docs/engineering/plan.md). Optional PostHog analytics use `VITE_POSTHOG_KEY` and `VITE_POSTHOG_HOST`; see [environment example](.env.example), the Worker variables, and the [analytics event catalog](docs/engineering/analytics.md). Configure your analytics token and host for your own deployment, or explicitly disable analytics. Session recording is off; resume text, email and phone numbers must never be sent to analytics. Review rate limits for registration and OAuth token endpoints.

</details>

## How we validate fidelity

A browser preview and an export should agree, but a matching preview does not prove an import reproduced the original. Resume AI tests source-to-preview, source-to-export and preview-to-export independently using fictional fixtures; the checks inspect rendered images, ordered text, page geometry, font styling, colors and link annotations, not just snapshots of the data model.

```sh
npm run typecheck
npm test
npm run audit:destiny
npm run build
npm run test:browser
```

Browser tests require Chromium and Poppler. Native fidelity comparisons also use Python tools, LuaLaTeX/XeLaTeX and LibreOffice. The reproducible [Docker verification harness](scripts/docker/README.md) and [fidelity guide](docs/engineering/pdf-fidelity.md) describe the exact dependencies, corpus and comparison process. No private resumes are needed.

Want to report a layout regression? Include the format, renderer, expected and actual page count, and a minimal fictional fixture or reproduction. See [issues](https://github.com/unownone/resume-ai/issues) and [security reporting](SECURITY.md).

## Learn more

| Link | What you'll find |
| --- | --- |
| [Resume AI product overview](https://ikr.one/resume/) | Product in context and getting started |
| [Import and export engineering](https://ikr.one/blog/resume-ai-import-export/) | The multi-day fidelity work |
| [Resume builder architecture](https://ikr.one/blog/resume-builder-architecture/) | Rendering choices and trade-offs |
| [Visual regression testing with agents](https://ikr.one/blog/visual-regression-testing-agents/) | The evidence-driven testing process |
| [Product brief](docs/product.md) · [Design system](docs/design/system.md) | Model, UX and design primitives |
| [MCP contract](docs/mcp.md) · [Rendering research](docs/research/engine.md) | Interfaces and architecture |

### The professional universe

Resume AI is part of a set of independent tools from [ikr.one](https://ikr.one/). Use [jobOS](https://jobs.ikr.one/) for job discovery and application management, and Resume AI for the documents you use along the way. Learn about [jobOS](https://ikr.one/jobos/) or explore its [repository](https://github.com/unownone/jobos).

## License

Original Resume AI code is licensed under [Apache-2.0](LICENSE). Third-party assets retain their respective licenses; see [NOTICE](NOTICE).

Made with love by [ikr.one](https://ikr.one/).

### Candidate self-review backend (IKR-81, disabled)

The approved working rubric measures general quality independently of an optional job description. It evaluates an exact visible editor revision. Export integrity remains unverified. Hosted Jev is the only review path; it is gated until independently validated. Automatic edits, publishing and employer ranking are outside the review scope. The next milestone is [independent validation and staging](docs/engineering/review-engine.md).

### Private review inspector (IKR-83)

For signed-in users, Review opens the hosted Jev inspector. An optional job description adds a job-match score; leaving it blank requests résumé quality alone. The explicit Review action discloses data destination and the maximum credit cost (one verified review). Signed-in users have five free daily credits. Guests sign in to review and can explicitly save their current draft privately after signing in. The hosted service remains gated. Existing historical local results remain stored but are not presented as hosted reviews. No review edits or publishes the résumé.

The owner approved compact evidence suggestions and separate proposed/declared tag designs. Hosted verified results support deterministic suggestions and [private skills and targets](docs/engineering/review-tags.md). Approve or dismiss cited skills separately from **My targets**. Saving requires migration 0008. Open **Suggestions** on a current review to inspect up to two prompts. **View evidence** selects the exact cited passage. Dismissing a saved suggestion leaves the evidence, score and resume unchanged.

All new hosted review is account-only. The temporary editor directs a person to sign in without sending draft data to Jev or creating a review cookie; saving the draft privately remains a separate explicit action. Signed-in owners can open **History** to inspect, compare or explicitly delete private results. Only compatible contexts produce deltas. Hosted activation still requires independent validation and a verified staging run.

### Writing directly on the resume (IKR-100)

In unlocked drafts, click text on the paginated page to edit it. **Hide fields** and **Show fields** change the space available to the page. Use **Add** for empty entries and new sections. Hover over or focus a block to reveal its grip. Drag across a sibling to preview the new order. Hold over the middle of a compatible parent until the destination is named, then release to nest. Escape cancels. Click the grip for move buttons and **Move into**. Use the floating formatting bar when writing. A section or employer moves with its children. Keep the fields panel for advanced styling, dates, hidden content and imported or split text that has no single editable span.

The approved direction is one document with optional fields and side-by-side review. The next milestone is direct editing for split paragraphs and imported vector text. See [editor decisions](docs/design/document-workspace.md).
