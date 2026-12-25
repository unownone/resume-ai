# resume-ai

**Resume AI** is the product name. The live deployment is [https://resumes.ikr.one/](https://resumes.ikr.one/). Public attribution: made with love by [ikr.one](https://ikr.one/), with GitHub at [https://github.com/unownone](https://github.com/unownone), plus [jobOS](https://jobs.ikr.one/), [Prosume](https://resume.ikr.one/), and [Hire a Cat](https://hire-a-cat.com/). Do not point visitors at this private repository (`unownone/resume-ai`; there is no public Resume AI repo). This README is for people who already have repo access; `unownone/resume-ai` remains **private**.

Create a resume by hand or through a connected agent. Open the same draft from either interface, tailor a private variation using verified facts, then publish a specific revision or export a PDF.

**Working local build.** The editor, OAuth MCP service and synthetic demo run locally. Cloud deployment is pending.

[Gallery](https://enhancv.com/resume-templates/) benchmark coverage includes 23 primary examples and 101 category samples, mapped to 25 reusable layout families. These are original variants with Google Fonts, optional cropped portraits and company monograms. Proprietary logos and sample identities are excluded. Three earlier presets remain available.

## Local development

Use Node 24 and npm. Run `npm ci`, `npm test` and `npm run dev`. Open the loopback URL printed by Vite. The development server uses a shared fictional account and SQLite in local.sqlite. Keep it on localhost. Set RESUME_DB to a fresh file to isolate a demo. Never use real candidate data in this mode.

Optional browser analytics uses `VITE_POSTHOG_KEY` and `VITE_POSTHOG_HOST` (see `.env.example`). Leave the key empty to keep local development, CI and tests offline. Production builds use those variables when the build environment or `.env` files set them; otherwise Vite reads the public token and EU host from `vars` in `wrangler.jsonc`. The EU ingestion host is `https://eu.i.posthog.com`. Analytics never sends resume text, emails or phone numbers, and session recording stays off.

The React editor keeps edits in a local working copy until **Save draft** (or Ctrl/⌘+S), supports keyboard and pointer reorder, templates, knowledge blocks, private forks, history, reviewed MCP edits and named public snapshots. Export PDF prepares a selectable-text PDF locally with clickable links. Once it’s ready, tap Download PDF; no print dialog is used. Published links open a read-only reader without workspace controls; new public versions include the exact PDF prepared during publishing. Private exports never upload a PDF. Undo and redo affect the working copy, and **History → Revert to published version** loads the live snapshot without saving or republishing it. MCP draft writes continue to save immediately, independent of the web editor. LaTeX import reads only global design metadata exported by this app. LuaLaTeX export requires the named Google Fonts locally.

### Destiny UI

The TypeScript app imports controls and scoped CSS from [@unownone/destiny](https://github.com/unownone/destiny). Use the workspace's existing theme setting or the device theme on standalone screens. Portal content stays under the themed root. The Vite scope boundary excludes `.resume-sheet` so the UI reset cannot restyle authored text, links, template samples or printed pages. Keep document typography and PDF styles independent of the app theme.

This private repository pins Destiny 1.5.0 in `vendor/`. It was built with Node 24 and `npm pack --ignore-scripts` following a library build from the validated Destiny source merged as `bed7a3c015e7a2cddbcc31af40df9167e1929834223fd95ea3c8a04e3d567d60` (PR #5). Its SHA-1 is `dd6d7e1759472975d922ba0b878f69bdfcb38063`. npm checks SHA-512 via the lockfile. Keep the package private.

For upgrades, authenticate to GitHub Packages with read access outside the repo. Run `npm pack @unownone/destiny@VERSION --registry=https://npm.pkg.github.com --pack-destination vendor`, then `npm install --save-exact ./vendor/unownone-destiny-VERSION.tgz`. Remove the superseded archive and rerun the verification workflow locally. Once all build environments have read access, configure the @unownone scope for GitHub Packages and replace the file dependency with the exact registry version. Never commit tokens.

### Reproduce the recording

Start the local demo with a new SQLite path on port 5199. With Chromium and Playwright FFmpeg available, run `node scripts/demo.mjs`. Set CHROME and DEMO_DIR to customize the executable and output. The script uses a real OAuth grant, MCP SDK and a fixed proposed edit against fictional data. Only run in isolated development environments.

### Connect an agent

Configure a Streamable HTTP client for `/mcp` on the app origin. Use OAuth authorization code with S256 PKCE and public client registration. Select a resume block and choose **Copy block ID** from the contextual toolbar’s overflow palette. Paste it into your agent with the instruction. Request `read` to resolve the ID and add `write` to return a suggestion for review. Copying does not create a queue entry or grant access. The legacy `selection` scope is limited to existing queued requests. For the broader workspace request `read`, add `write` for edits and `publish` to share. Agent access lists grants and supports revocation. See [the skill](skills/resume-ai/SKILL.md) and [live tool definitions](server/service.ts). The proposal workflow uses the user's external agent. There is no bundled LLM. Preview links require the same signed-in account.

### Layout verification

See [design system](docs/design/system.md) and [gallery definitions](packages/templates/gallery.ts). Layouts are independent implementations of the reference families. The benchmark uses synthetic content and checks for missing text, overflow, pagination differences and rendering errors. It does not certify pixel identity or every possible resume.

Run `node scripts/benchmark.mjs` with Chromium and Poppler installed. Set OUTPUT to a directory to keep generated PDFs. For responsive checks start a fresh local Vite demo, then run `BASE_URL=http://127.0.0.1:5173 node scripts/ui-checks.mjs`.

For same-revision source, preview and PDF comparisons, see the [PDF fidelity feedback loop](docs/engineering/pdf-fidelity.md). The synthetic suite needs no private resume or third-party PDF.

### Cloudflare staging

Enable Google sign-in in Firebase and authorize the deployment domain. Production uses web/firebase-public.json for jobOS sign-in. To change projects, override VITE_FIREBASE_CONFIG with public web JSON at build time and match FIREBASE_PROJECT in wrangler.jsonc. Verify the configured D1 database ID before deploying. The Worker checks D1 on its first request and creates missing objects from server/schema.sql and server/oauth.sql. Changes to existing objects still require migrations. Production `npm run build` bakes `VITE_POSTHOG_KEY` and `VITE_POSTHOG_HOST` from the build environment when set, otherwise from `wrangler.jsonc` `vars`. Build with `npm run build`, inspect `npx wrangler deploy --dry-run`, then use `npm run deploy` with authorized Cloudflare credentials. Production never enables dev login. Configure edge rate limits for registration and token endpoints before public exposure.

This first build stores JSON in D1 and generates pages on device. There is no persistent binary artifact store yet. R2 and inline MCP images are deferred. The workspace has an 850 KB JSON cap, a 30-entry recent history view and polling for changes. Direct forks support text and sibling-order comparison. Structural conflicts need manual review. Live Firebase, Cloudflare and third-party agent hosts need staging verification.


| Start here | Decision it supports |
| --- | --- |
| [Design review](docs/design/review.md) | Which desktop, mobile and agent interactions should we build? |
| [Product brief](docs/product.md) | What stays synchronized, private or public? |
| [MCP contract](docs/mcp.md) | How does an agent complete the whole workflow? |
| [Rendering research](docs/research/engine.md) | Which engine should we measure first? |
| [Browser timing](docs/research/browser.md) and [native TeX](docs/research/native.md) | Can local preview stay below one second? |
| [Delivery plan](docs/engineering/plan.md) | How will we verify and ship on Cloudflare? |
| [Team instructions](AGENTS.md) | How do we resume work across sessions? |

![Desktop editor design study](docs/design/editor.png)

![Mobile library, quick edit and MCP preview](docs/design/companion.png)

## Decision log

- **Dec 25 workspace redesign approved** · Destiny 1.5 controls for grouped design, focused font management, one export dialog, document title and share menus, collapsible sidebar with temporary full-width overlay, date-grouped history with exact revision verification, and persistent home import drop targets. Existing revision timestamps remain unknown rather than invented; current exact public links require identity and revision match and older private revisions remain available only to their owner. Save, publish, lock and import-review rules remain explicit. Validate on desktop/mobile, local browser and the unchanged strict transfer corpus before rollout.

- **Public attribution and crawl metadata requested** · Add the visible credit “Made with love by ikr.one” linking to https://ikr.one/, mention GitHub via the public profile https://github.com/unownone, and keep the product name Resume AI. Serve homepage title, description, canonical, Open Graph, Twitter cards, icons, JSON-LD, robots.txt and sitemap.xml. Keep private workspace routes and published resume links noindex and out of the sitemap. Next milestone is review of this Resume AI PR. Do not merge or deploy from the review branch.

- **Private jobOS transfer requested** · Add read-scoped account identity and allow an authenticated owner to send an exact saved revision PDF from a private revision view opened by jobOS. Verify the shared receipt configuration and popup flow on staging before enabling transfers.

- **Destiny integration requested** · Port the workspace, authentication, consent and reader controls to Destiny. Keep a single inset field focus indicator and preserve saved document designs. Next milestone is review of the Resume AI PR, including a signed-in staging check before rollout. The MCP tools, validation, scopes and publishing rules remain unchanged.

- **Requested** · React web and mobile web, hosted MCP, Firebase Google sign-in, Google Fonts, structured JSON, LaTeX interchange, PDF export, Cloudflare Workers, D1 and R2. Keep provider details replaceable.
- **Proposed** · A variation starts independent. A published link pins a snapshot. A copied fact retains provenance and requires an explicit refresh. A single layout engine serves web and MCP.
- **Open** · Supported LaTeX families, rendering library after measurements and acceptable layout tolerances. Record the user's design feedback here before starting implementation.

- **Dec 19 editor and MCP revision** · Preserve work experience as employer entries, optional nested roles, and independently styled lists. Owners can rename sections and review optional grouping suggestions; opening an existing resume never rewrites it. Keep text marks and hyperlinks consistent between editor preview and browser PDF, verify exact saved drafts through MCP, and preserve the active workspace across safe revalidation.
- **Mobile sign-in rollout** · Mobile Safari sign-in still requires an end-to-end check after the [same-origin Firebase setup](docs/firebase-auth.md). Do not enable the redirect flag until Firebase and Google OAuth allowlists are ready.
- **Regression checks** · In addition to `npm test` and `npm run build`, run `scripts/ui-checks.mjs`, `scripts/editor-tree-checks.mjs`, `scripts/workspace-state-checks.mjs`, and `scripts/fidelity-checks.mjs` with Node against separate fresh loopback demo databases. Fidelity checks require Chromium and Poppler and use fictional content only.

### TypeScript development

Node 24 runs erasable TypeScript directly. Runtime internal imports use explicit `.ts` or `.tsx` paths; Vite handles JSX. Run `npm run typecheck` as well as the existing runtime and browser suites. The shared domain, Worker/MCP service, browser entry and helpers are strictly checked. Some workspace orchestration remains in `web/App.jsx`; synthetic JavaScript tests still exercise untyped runtime inputs.

## Appearance decision

The approved workspace uses Paper only, with System, Light and Dark modes and Comfortable or Compact density in Settings. Reset restores System, Paper and Comfortable. Old scheme preferences are ignored; document colors and typography remain unchanged. Preferences stay on this device and do not enter draft or MCP data. The folded document and check mark identify the app. Run `npm run test:browser -- scheme-checks` for the isolation check. The settings flow was approved for release.

### Workspace state

The editor uses Redux for owner-scoped server snapshots and its working view. A
background refresh keeps the mounted workspace, rejects older revisions and
reuses unchanged draft rows. The editor keeps its tab, zoom, open blocks and
unsaved buffer across same-tab reloads where browser storage is available.
Firebase retains ownership of sign-in and tokens; no credential or full server
snapshot is persisted by Redux. A guest workspace stays in memory.

Signal was selected for the workspace. Space Grotesk is the single UI family. The document font picker and PDF rendering remain independent.

### Resume locks

Signed-in owners can open **Resume Settings** and set **Lock template**,
**Lock resume**, or **Unlock**. The title shows the active lock. A template
lock keeps the existing tree, presentation, rich-text marks and link targets
fixed; wording, existing labels and dates can be updated and published.
A full lock allows reading and private PDF export but blocks draft changes,
draft forks and public-link mutations. Turn the lock off before removing or
changing a public link. A lock never republishes a document or changes the
PDF attached to an existing public revision.

MCP can read the current lock in `workspace`; it cannot set or clear it.
All mutation routes use the same server restrictions. Changing a lock creates
a revision so older saves and pending AI edits are not revived after unlocking.

### Reusable knowledge in new drafts

The owner requested starting drafts with standard resume sections and optional reuse of saved knowledge. New drafts can apply matching knowledge entries by section, with a list of entries shown before creation. Semantic block trees retain nested content and hidden state while document design stays with the chosen template. Copies link back to their knowledge entry and remain independent of later edits. Existing text-only facts are still supported. MCP clients can inspect the same content through `workspace` and save structured entries with `fact_save`; see the Resume AI skill. The next milestone is review and staging verification with fictional data.

### Contextual editor (Destiny 1.4.0)

Approved: a single selection toolbar, icon-first block action palette, docked desktop inspector / mobile sheet, compact inputs, state-aware save button, and intrinsic collapsed section heights. Selection actions are checked against the active node, exact captured text and range; editing stays in the existing local draft buffer. The underlying renderer, import/export, locks and MCP authorization remain unchanged.
