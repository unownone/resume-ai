# Resume AI Learn architecture specification

Status: Proposal for approval (IKR-76 Phase 1, branch `learn-hub`). No production code has been changed yet.

## Scope and boundaries

Resume AI Learn lives at `https://resumes.ikr.one/learn/` on the existing Resume AI origin. It is a public, static learning hub for job seekers and readers who want practical resume guidance, annotated synthetic examples, and a direct handoff into the free guest editor.

It is distinct from:

- Private workspace `/knowledge`: stays authenticated and disallowed in `public/robots.txt`.
- Product overview `https://ikr.one/resume/` and app homepage `https://resumes.ikr.one/`: remain the transactional destinations for "free resume builder" and "AI resume builder" queries (`IKR-23`, `IKR-37`).
- Personal engineering blog `https://ikr.one/blog/`: retains canonical ownership of engineering essays such as `resume-ai-import-export`, `resume-builder-architecture`, `ai-agent-regression-gate`, and `visual-regression-testing-agents`.

No personal blog posts are copied into Learn, and no deployment coupling is introduced between `unownone/portfolio` and `unownone/resume-ai`.

## Content and editorial pipeline

Reuse the proven static-content pattern from `unownone/portfolio` (`astro.config.mjs`, `astro.editor.config.mjs`, `keystatic.config.mjs`, `scripts/fetch-posts.mjs`, `scripts/merge-blog.mjs`, `scripts/check-blog.mjs`, `src/lib/editorial.mjs`, `src/lib/markdown.mjs`) adapted locally inside `resume-ai`.

### Local-only editorial CMS

- `keystatic.config.mjs`: local storage (`storage: { kind: "local" }`) defining three collections under `content/learn/`:
  - `categories` (`content/learn/categories/*.json`): `name` (slug field), `description`, `order`.
  - `articles` (`content/learn/articles/*.json`): `title` (slug field), `status` (`"draft" | "published"`, default `"draft"`), `order`, `featured`, `category` (relation to `categories`), `tags`, `authorName` (default `"Imon Kalyan Roy"`), `authorUrl` (default `"https://ikr.one/"`), `publishedDate`, `updatedDate`, `description`, `seoTitle`, `seoDescription`, `coverFile` (relative to `public/learn-media/`), `coverAlt`, `coverCaption`, `readingPathStep` (optional integer for the start-here path), `sampleSlug` (optional relation to `samples`), `ctaLabel`, `ctaHref`, `sources` (array of `{ title, url, accessedDate }` citations), `relatedSlugs` (explicit list of 2 to 3 related guide slugs with tag/category fallback), and `markdown` (body text).
  - `samples` (`content/learn/samples/*.json`): public, read-only synthetic resume fixtures strictly separated from user drafts. Fields: `title` (slug field), `status` (`"draft" | "published"`), `roleLabel`, `careerStage`, `description`, `provenance` (explicit note confirming synthetic authorship and zero user data), `rights` (e.g., `"Apache-2.0 synthetic fixture"`), `annotations` (array of `{ nodeId, heading, note, kind: "before" | "after" | "why" }`), `design` (`ResumeDesign`), and `children` (`ResumeNode[]`).
- `astro.editor.config.mjs`: standalone Node + React + `@keystatic/astro` server bound strictly to `127.0.0.1` via `npm run editor`. Production builds never import or mount Keystatic.

### Build-time content generator (`scripts/fetch-learn.mjs`)

Adapted from `portfolio/scripts/fetch-posts.mjs`, `src/lib/editorial.mjs`, and `src/lib/markdown.mjs`:

- Validates every category, article, and sample slug against `/^[a-z0-9]+(?:-[a-z0-9]+)*$/`.
- Rejects duplicate slugs across articles, categories, and samples.
- Validates `publishedDate` and `updatedDate` as real ISO `YYYY-MM-DD` dates (`updatedDate >= publishedDate`, neither in the future). Published articles require `publishedDate`.
- Validates `sampleSlug` references resolve to a `published` sample (a published article must never reference a draft sample).
- Validates cover and inline images exist under `public/learn-media/`, carry non-empty `alt` text, and have supported PNG/JPEG/WebP dimensions.
- Compiles `markdown` with Markdoc using a strict tag allowlist (`p`, `h2`..`h6`, `strong`, `em`, `s`, `a`, `img`, `ul`, `ol`, `li`, `blockquote`, `pre`, `code`, `hr`, `br`, `table`, `thead`, `tbody`, `tr`, `th`, `td`). Blocks raw HTML, Markdoc tags/variables/functions, H1 inside body, protocol-relative URLs, and non-HTTPS external links. Generates stable deduplicated heading IDs and reading time (`Math.max(1, Math.ceil(words / 220))`).
- Emits `.generated/learn.json` containing strictly `status === "published"` categories (that have at least one published article), articles, and samples. Draft entries never enter `.generated/learn.json`.

### Static Astro build and merge

- `astro.config.mjs`: `output: "static"`, `outDir: "./.astro-learn-output"`, `trailingSlash: "always"`, `site: process.env.SITE_URL || "https://resumes.ikr.one"`.
- Routes emitted into `.astro-learn-output/`:
  - `/learn/index.html` (Learn hub index)
  - `/learn/<slug>/index.html` (individual guide)
  - `/learn/category/<slug>/index.html` (category listing, emitted only for categories with at least one published article; no empty or tag index pages to avoid thin pages)
  - `/learn/rss.xml` (RSS 2.0 feed of published articles only)
  - `/learn/404.html` (clean static 404 for unknown `/learn/*` paths, styled in Destiny Paper with `noindex, nofollow`)
- `scripts/merge-learn.mjs`: copies `.astro-learn-output/learn`, `.astro-learn-output/_astro`, and generated `sitemap.xml` / `llms.txt` additions into `dist/` after `vite build`.
- `package.json` build script becomes:
  `npm run content:learn && npm run audit:destiny && vite build && astro build && node scripts/merge-learn.mjs && node scripts/check-learn.mjs`
  (`audit:destiny` checks `web index.html` and will also cover `src/learn` once templates exist).
- Existing `resume-ai` dependencies stay lean: Astro, `@astrojs/node`, `@astrojs/react`, `@keystatic/astro`, `@keystatic/core`, and `@markdoc/markdoc` are `devDependencies` only and do not bloat the browser app bundle or Cloudflare Worker bundle.

### Shared pattern note

Rather than publishing a shared workspace package across two separate git repositories (which would introduce brittle version/deployment coupling), keep `scripts/lib/editorial.mjs` and `scripts/lib/markdown.mjs` self-contained inside `resume-ai`, clearly noting their origin in `unownone/portfolio` so future bug fixes can be ported cleanly.

## Cloudflare Worker, Vite dev, and routing compatibility

Current state audited from `resume-ai`:

- `wrangler.jsonc`:
  - `assets.directory` is `"dist"`, `not_found_handling` is `"none"`.
  - `run_worker_first` lists `["/api/*", "/oauth/*", "/.well-known/*", "/mcp", "/__/auth/*", "/__/firebase/init.json", "/", "/index.html", "/resumes", "/resumes/*", "/templates", "/knowledge", "/connect", "/authorize", "/r/*"]`.
  - `/learn` and `/learn/*` are intentionally absent from `run_worker_first`, so Cloudflare serves static files directly from `dist/learn/...` with zero Worker execution and zero risk of falling through to the workspace auth shell.
- `server/cloudflare.ts`:
  - Lines 41 to 44 forward requests to `env.ASSETS.fetch(req)` only when `route.kind === "missing" && /\.[A-Za-z0-9]+$/u.test(url.pathname) && url.pathname !== "/index.html"`.
  - Add a defensive early check in `server/cloudflare.ts`: if `url.pathname === "/learn"` or `url.pathname.startsWith("/learn/")`:
    - Redirect extensionless paths lacking a trailing slash with `308` to `url.pathname + "/" + url.search` (preserving query parameters).
    - Otherwise delegate directly to `env.ASSETS.fetch(req)`, falling back to `dist/learn/404.html` with HTTP `404` and `X-Robots-Tag: noindex, nofollow` if missing.
  - Because `run_worker_first` omits `/learn/*`, Cloudflare's edge serves valid static pages directly, and if a missing `/learn/*` path hits the Worker or if `run_worker_first` is ever checked in tests, behavior remains identical. Verify Cloudflare `assets.html_handling` (`auto-trailing-slash` default) during `wrangler dev` and preview deployment so `/learn` and `/learn/<slug>` issue canonical redirects without losing query strings.
- `vite.config.ts` (`configureLocal`):
  - Currently intercepts any path not matching `/^\/(api\/|oauth\/|\.well-known\/|mcp$)/` and sends extensionless paths through `sitePage`, which returns 404 for `/learn/`.
  - Update `configureLocal` so requests to `/learn` or `/learn/*`:
    - Redirect extensionless paths without trailing slash to `<path>/<search>`.
    - In `vite preview` (prebuilt `dist/`), serve the corresponding static file from `dist/` (`index.html` for directory paths, or `dist/learn/404.html` with 404).
    - In `vite` dev, either serve built `.astro-learn-output/learn/...` when present or redirect/inform devs to run `npm run dev:learn` (Astro dev server on a separate loopback port).
- Private route isolation:
  - `/knowledge`, `/resumes`, `/resumes/*`, `/templates`, `/connect`, `/authorize`, `/api/*`, `/oauth/*`, `/mcp`, and `/r/*` remain unchanged.
  - No auth tokens, session cookies, or D1 bindings are read for `/learn/*`.
- Preview `noindex` guard:
  - Add `scripts/site-indexing.mjs` mirroring `portfolio/site-indexing.mjs`: `shouldNoindex(env)` returns `true` when `SITE_NOINDEX === "1"` or when `WORKERS_CI === "1"` / `WORKERS_CI_BRANCH !== undefined` and `WORKERS_CI_BRANCH !== (SITE_PRODUCTION_BRANCH || "main")`.
  - On non-production builds, emit `noindex, nofollow` in `<meta name="robots">` on Learn pages and append `X-Robots-Tag: noindex, nofollow` in `dist/_headers` for preview deployments. Production `main` stays indexable for `/` and published `/learn/*`.

## Guest-safe editor handoff contract

The conversion path from an article to the editor must work with zero sign-in and zero side effects on existing user data.

### URL contract

- Learn CTA link format: `/resumes/new?sample=<sample-slug>`.
- Example: `/resumes/new?sample=swe-backend-mid-level`.
- Also link back to the originating guide via optional `?from=<article-slug>` solely for safe analytics attribution (validated against the published article slug allowlist; never stored as resume content).

### Resolution and draft safety

- Expose a small public, read-only sample manifest generated from `content/learn/samples/` (published entries only) so the client bundle can load a sample without calling D1 or requiring authentication. Keep the manifest lightweight by bundling sample JSON modules lazily on `?sample=` navigation so the main editor startup bundle stays small.
- Extend `SiteRoute` in `web/routes.ts` for `/resumes/new`:
  `{ kind: "workspace"; page: "Resumes"; create?: boolean; sample?: string }`
  where `sample` is validated against `/^[a-z0-9]+(?:-[a-z0-9]+)*$/`. Unknown or draft sample slugs fail safely to the standard New Draft modal with a quiet notice (no crash, no leak).
- When `route.sample` matches a published synthetic sample:
  - In **guest mode**: create a brand-new local guest draft in memory / client session buffer initialized with `structuredClone(sample.children)` and `structuredClone(sample.design)`, named `<sample.roleLabel> (sample)`, with `revision: 1`. Navigate to the editor view for that draft. Do not overwrite any existing guest draft already in the tab. Do not issue any `POST`/`PUT`/`PATCH`/`DELETE` request to `/api/*`.
  - In **signed-in mode**: never silently overwrite an existing draft and never silently write to D1 on page load. Show a compact confirmation (or load into a fresh unsaved draft option) so the user explicitly chooses "Create copy in my workspace" before persisting to the server.
  - Publishing always remains a separate, explicit user action.

### Coordination with Backlog template issues

`IKR-44` (public template library), `IKR-45` (downloadable `.tex`/`.zip`/`.docx` templates), `IKR-52` (template try-on), and `IKR-53` (try-on conversion) are all still in Backlog. Keeping the sample handoff inside `/resumes/new?sample=<slug>` lets Learn ship independently now while allowing template try-on to reuse the same static sample schema and `source: "sample"` event later. Do not claim direct `.docx` import anywhere in Learn copy or CTAs; Resume AI imports PDF, standalone `.tex`, LaTeX ZIP projects, and extracted evidence JSON, and exports PDF, editable `.docx`, and portable LaTeX ZIP.

### Unobtrusive navigation entry points

1. `resume-ai/web/WorkspaceNavigation.tsx`: add a secondary external/anchor link `Learn` (`href="/learn/"`) outside the primary workspace list (separate from private `Knowledge base`, visually quieter, opens in the same tab so browser history stays natural). Do not alter existing editor pane layout or keyboard shortcuts.
2. `resume-ai/server/pages.ts`: add a single quiet `Learn` link on the public homepage static shell (`isPublicHomepage(route)` branch) and footer.
3. `unownone/portfolio/resume-page.js`: add a quiet `Resume guides` link pointing to `https://resumes.ikr.one/learn/` alongside the existing `Setup guide` link in a separate small follow-up PR on `portfolio` once Learn is live.

## SEO, discovery feeds, and privacy-preserving analytics

### Per-page HTML metadata and structured data

Every published Learn HTML page returns HTTP `200` with:

- Unique `<title>` and `<meta name="description">` (respecting `seoTitle` / `seoDescription` overrides).
- Self-referencing `<link rel="canonical" href="https://resumes.ikr.one/learn/.../">` (always trailing slash).
- `<meta name="robots" content="index, follow">` on production (`noindex, nofollow` on preview builds and `404.html`).
- Open Graph (`og:type="article"` for guides, `"website"` for index/category, `og:title`, `og:description`, `og:url`, `og:image`, dimensions, alt, `article:published_time`, `article:modified_time`) and Twitter `summary_large_image` tags.
- JSON-LD `@graph`:
  - Article pages: `BlogPosting` (or `Article`) with `headline`, `description`, `url`, `mainEntityOfPage`, `author` (`Person` Imon Kalyan Roy, `https://ikr.one/`), `publisher` (`Person` / `ikr.one`), `datePublished`, `dateModified` (only when genuinely updated), `image`, plus `BreadcrumbList` (`Learn` -> Category -> Article).
  - Hub and category pages: `CollectionPage` + `BreadcrumbList`.
  - No fabricated `FAQPage` markup, fake ratings, or review schemas.
- Visible author name, publication date, and substantive updated date (when present) in HTML matching JSON-LD.

### Discovery files (generated, never hand-edited out of sync)

- `dist/sitemap.xml`: generated at build time containing `https://resumes.ikr.one/`, `https://resumes.ikr.one/learn/`, published category URLs, and published article URLs with `<lastmod>` matching `updatedDate || publishedDate` where available. Zero drafts, zero private routes.
- `dist/learn/rss.xml`: generated RSS 2.0 feed listing published articles sorted newest first.
- `public/robots.txt`: already allows `/` (which covers `/learn/`) while disallowing `/resumes`, `/templates`, `/knowledge`, `/connect`, `/authorize`, `/api/`, `/oauth/`, `/mcp`, and `/r/`. Add `Sitemap: https://resumes.ikr.one/sitemap.xml` (already present).
- `dist/llms.txt`: preserve existing Resume AI product/setup/MCP copy from `public/llms.txt` and inject a curated `## Learn guides` section generated strictly from published Learn articles and categories. Never include draft slugs or private paths.

### Privacy-preserving analytics

- `web/site-section.ts`: extend `SiteSection` union with `"learn"`. Map `/learn` and `/learn/*` to `"learn"` in `getSiteSection(pathname)`.
- Learn and template static pages initialize the shared scrubbed PostHog setup from `web/analytics.ts`. Production builds fall back to Wrangler `VITE_POSTHOG_KEY` and `VITE_POSTHOG_HOST`. If those values are absent, or the host is not production, analytics cleanly no-ops. See [analytics](analytics.md).
- Tracked events (extending `web/analytics.ts`):
  - `$pageview` (with `site_section: "learn"` and article `slug` / `category`).
  - `learn_article_viewed` (`{ slug, category }`).
  - `learn_example_opened` (`{ slug, sample_slug, target: "editor" | "download_checklist" }`).
  - `resume_created` (existing event, extend `source` union to `"blank" | "import" | "sample"`).
  - `resume_exported` (existing event, `{ format: "pdf" | "word" | "latex" }`).
  - `signup_completed` (optional event fired only after explicit sign-in completion, no email/name payload).
- Strictly prohibited in analytics payloads: resume body text, imported file names/contents, email addresses, phone numbers, OAuth parameters, or arbitrary user-entered search strings.

## Verification and negative-test plan

Run locally on `learn-hub` during Phase 4+ before merge, then verify against the deployed Cloudflare preview and production URL:

1. Content and schema validation (`scripts/check-learn.mjs`, modeled on `portfolio/scripts/check-blog.mjs`):
   - Every published article, category, and sample parses cleanly, has unique slugs and canonicals, real chronological dates, valid images with alt text, heading anchors matching TOC, and `Article`/`BreadcrumbList` JSON-LD matching visible HTML.
   - Internal links across all Learn pages resolve to emitted routes (or verified external HTTPS allowlist).
   - `dist/sitemap.xml`, `dist/learn/rss.xml`, and `dist/llms.txt` contain every published article and omit every excluded path.
2. Draft-leak negative tests:
   - Fixture draft article and draft sample in `content/learn/` must NOT appear in `.generated/learn.json`, `dist/learn/`, `dist/sitemap.xml`, `dist/learn/rss.xml`, `dist/llms.txt`, or the client sample manifest.
   - Attempting `/resumes/new?sample=<draft-slug>` must not load draft content.
3. Routing and security tests (`server/pages.test.mjs` + Worker/preview checks):
   - `/learn/` returns 200 static HTML (never the workspace auth shell).
   - `/learn` and `/learn/<slug>` redirect with trailing slash preserving query strings.
   - `/learn/does-not-exist/` returns 404 with `noindex, nofollow`.
   - `/knowledge` remains private workspace shell with `noindex`.
   - Preview environment build sets `noindex, nofollow` and `X-Robots-Tag: noindex, nofollow`.
4. Browser accessibility, readability, and guest handoff (`scripts/ci-browser.mjs` / Playwright):
   - Desktop (`1280px`+) and mobile (`390px`) in light and dark Destiny Paper themes.
   - Keyboard focus ring, skip link, heading order, contrast, 44px mobile touch targets, mobile TOC collapse/expand, reduced motion.
   - Clicking "Open example in editor" as a guest loads the synthetic sample into a fresh guest draft, preserves any pre-existing guest draft, performs zero `/api/*` writes, and allows PDF export.
5. Regression coverage:
   - `npm run typecheck`, `npm test`, `npm run audit:destiny`, `npm run build`, and existing workspace/auth/MCP tests pass unchanged.
6. Post-deploy verification:
   - Fetch live `https://resumes.ikr.one/learn/`, one article, `sitemap.xml`, `learn/rss.xml`, `robots.txt`, and `llms.txt` to verify status codes, canonicals, headers, and zero preview leaks.
   - Record Search Console crawl/index baseline and confirm privacy-preserving PostHog events arrive without PII.
