# Public crawl files and indexing

- **Canonical origin:** `https://resumes.ikr.one`
- **Crawl assets:** `public/robots.txt` and `public/sitemap.xml` ship with the Vite build and are served from Worker `ASSETS` for extension paths (see `server/cloudflare.ts`).
- **Sitemap:** Lists only the product homepage. Published resume URLs (`/r/:slug`) are never listed.
- **robots.txt:** Allows `/`, disallows workspace, API, OAuth, MCP, and `/r/` prefixes.
- **Homepage SSR:** Search metadata and visitor credit (`ikr.one` + GitHub profile) live in `server/pages.ts` / `server/seo.ts`.
- **Noindex:** Workspace (except the public library landing), authorize, revision, published HTML (`/r/:slug`), 404s, and published PDFs use `noindex` (meta and/or `X-Robots-Tag`).