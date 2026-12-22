# Public site SEO and discoverability

**Status:** research evidence (Dec 2026). Measurements are from `curl` against production unless noted. Do not treat this file as Search Console data.

## Measured production responses

Commands run on 2026-12-22 (UTC) against `https://resumes.ikr.one/`.

| URL | HTTP status | Notes |
| --- | --- | --- |
| `/` | 200 | `Content-Type: text/html; charset=utf-8` |
| `/robots.txt` | 404 | No robots policy served at the site root |
| `/sitemap.xml` | 404 | No sitemap served at the site root |
| `/r/fake-slug` | 404 | Synthetic slug; title in body: `Resume not found · Resume AI` |

### Home HTML (`GET /`)

- **`<title>`:** `Your resumes · Resume AI`
- **`<meta name="description">`:** absent (not observed in response body)
- **`<link rel="canonical">`:** absent
- **Link to `https://ikr.one/`:** absent in server-rendered HTML
- **`Cache-Control`:** `no-store` (response headers)
- **`X-Robots-Tag`:** not present on HTML responses measured here (contrast published PDF below)

Server-rendered shell includes a minimal `<main class="route-shell">` with heading, short copy, and a link to `/resumes/new`. The built asset bundle is referenced from `/assets/…`.

### User-reported Search Console note (not verified here)

The owner reported that Google Search Console last crawled `https://resumes.ikr.one/` on **14 Sep 2026** with a **404**, while the same URL now returns **200**. This repository cannot confirm GSC crawl history or indexing state without console access.

## How public HTML is produced (code paths)

Production routes listed in `wrangler.jsonc` use `run_worker_first` so the Worker handles `/`, `/r/*`, and other app paths before static assets.

1. **`server/cloudflare.ts`** — Non-API paths call `sitePage()` with the deployed `index.html` shell from the asset binding and, for `/r/:slug`, load JSON from `/api/public/:slug` for SSR content.
2. **`server/pages.ts`** — Replaces `<title>` and the `<!-- route:start -->` … `<!-- route:end -->` region in the template. Sets security headers (`Cache-Control: no-store`, `Referrer-Policy: no-referrer`, CSP `frame-ancestors 'none'`). Does **not** emit meta description, canonical, or `X-Robots-Tag` on HTML.
3. **`index.html`** — Base shell: viewport, theme-color, favicon, inline route-shell styles, placeholder main content between route markers.
4. **`vite.config.ts`** — Local dev mirrors the same `sitePage()` behavior via middleware and `transformIndexHtml`.
5. **`web/main.tsx`** — Hydrates the SPA; public reader route loads `PublicResumeReader`.
6. **`web/PublicResumeReader.tsx`** — Client footer: “Build your own at” → `https://resumes.ikr.one/`. Sets `document.title` to `Resume · resume.ai` after load (differs from SSR title pattern `… · Resume AI`).

Published resume SSR footer in `server/pages.ts` uses a relative home link (`<a href="/">resumes.ikr.one</a>`), not an absolute URL to the portfolio.

### Indexing signals today

| Surface | Signal |
| --- | --- |
| Published PDF (`server/published-pdf.ts`) | `X-Robots-Tag: noindex` |
| Published HTML `/r/:slug` | No `noindex` header or meta observed in `sitePage` |
| App shell `/`, workspace routes | No sitemap; `robots.txt` 404 |

## Recommendations (not implemented in this research pass)

### Backlink to `https://ikr.one/`

Approved public-facing credit (product name stays **Resume AI**):

**Made with love by ikr.one** ([https://ikr.one/](https://ikr.one/)), with GitHub at [https://github.com/unownone](https://github.com/unownone).

Do not link visitors to `https://github.com/unownone/resume-ai` (private; no public Resume AI repository). Current live footers still point only to `resumes.ikr.one`. Engineering/UI should add the credit above in the server shell footer and/or the React public reader footer.

### Site-level SEO hygiene (optional product decision)

If the **marketing home** (`/`) should be indexable:

- Serve `robots.txt` (allow/disallow explicitly).
- Add a small `sitemap.xml` for **fixed** public URLs only (e.g. `/`, `/connect`, documentation-linked paths)—not per-user content.
- Add `<meta name="description">` and `<link rel="canonical">` for stable routes in `renderSitePage` or the shell template.

If the product should stay **low-profile in search**, default-deny in `robots.txt` for `/` is still compatible with a footer credit link to `ikr.one` (crawlers follow links; the portfolio site is separate).

### Published `/r/:slug` pages and sitemaps

Per [engineering plan](../engineering/plan.md) **Publishing**: serve with revalidation or no-store and **no indexing by default**.

Published resumes are **share-by-link snapshots** of user-chosen revisions. They are not a curated public corpus.

| Approach | Recommendation |
| --- | --- |
| **Sitemap listing `/r/:slug` URLs** | **Do not.** A sitemap would enumerate private individuals’ resumes, conflict with “no indexing by default,” and require ongoing invalidation on unpublish. |
| **HTML indexing of `/r/:slug`** | **Default noindex** until an explicit per-publication or per-owner opt-in exists. Align HTML with PDF: `X-Robots-Tag: noindex` (and/or `<meta name="robots" content="noindex">` in SSR). |
| **Exception** | A future “public directory” or marketing showcase could use a separate namespace, explicit consent, and a dedicated sitemap—out of scope for current product shape. |

## Uncertainties

- Whether owners want `/` indexed for “Resume AI” branded search vs. portfolio-driven discovery only.
- Cloudflare Access or other edge rules in front of preview hosts (`*.resumes-preview.ikr.one`) may differ from production; this evidence is production only.
- Live published slug HTML was not measured (no fictional publish in this research); 404 path behavior only.

## Next decision (coordinator)

1. Approve **where** the approved credit appears (SSR footer only, client reader only, or both); copy is fixed as “Made with love by ikr.one … GitHub at https://github.com/unownone”.
2. Confirm **indexing policy**: keep `/r/*` noindex everywhere and omit resume URLs from any sitemap; decide separately whether `/` gets description, canonical, `robots.txt`, and sitemap.
3. Optional: fix **title consistency** (`resume.ai` vs `Resume AI` in `PublicResumeReader`).