# Public crawl files and indexing

- **Canonical origin:** `https://resumes.ikr.one`
- **Crawl assets:** `public/robots.txt`, `public/sitemap.xml`, and `public/llms.txt` ship with the Vite build and are served from Worker `ASSETS` for extension paths (see `server/cloudflare.ts`).
- **Sitemap:** Lists only the product homepage. Published resume URLs (`/r/:slug`) are never listed.
- **robots.txt:** Allows `/`, disallows workspace, API, OAuth, MCP, and `/r/` prefixes.
- **Homepage SSR:** Search metadata, Open Graph, Twitter cards, JSON-LD, and visitor credit (`ikr.one`, GitHub, jobOS, Prosume, Hire a Cat) live in `server/pages.ts` / `server/seo.ts`.
- **Sharing image:** `public/og.png` is a 1200×630 PNG of the Resume AI editor previewing a fictional complete resume. Icons include `/favicon.ico` (16/32/48), SVG, PNG favicon, apple-touch-icon, and `site.webmanifest`.
- **Noindex:** Workspace (except the public library landing), authorize, revision, published HTML (`/r/:slug`), 404s, and published PDFs use `noindex` (meta and/or `X-Robots-Tag`). Private pages do not emit Open Graph or JSON-LD.
- **llms.txt:** A static Markdown product and MCP discovery summary served as plain text at `/llms.txt`. It links only to fixed public documentation pages, describes the authenticated MCP endpoint separately, and omits private repositories, workspace content, and user-shared resume URLs. Keep its supported-format claims and documentation URLs current. Run `node --test server/llms.test.mjs`; after deployment, verify the live file returns HTTP 200 and `text/plain`, and all listed documentation links resolve.
