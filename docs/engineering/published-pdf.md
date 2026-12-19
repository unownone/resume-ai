# Public PDF delivery

Private editing, saving, and exporting do not upload a PDF. On explicit publish or
replace, the web publisher renders the saved revision and submits the same
downloadable bytes with the owner-authenticated `publish` operation. An MCP
caller with publish scope must send the exact approved revision's generated
`pdfBase64` or ask the owner to publish from the editor. The server checks the
saved revision and PDF framing/size; the client is responsible for rendering
that revision. The revision and authorization checks pin the publication
pointer, but do not cryptographically verify the contents of client-supplied
bytes. Framing validation is not a PDF content sanitizer. The response uses a
fixed PDF MIME type with nosniff, no referrer, same-origin resource policy, and
a frame-ancestor restriction. No browser PDF scripting/sandbox guarantees
are assumed; the PDF remains a user-authorized publication.

## Storage, cache and revocation

The existing private D1 database stores the PDF BLOB, limited to 1,500,000
decoded bytes under [D1's row limit](https://developers.cloudflare.com/d1/platform/limits/).
A successful workspace CAS flips the slug and the private artifact pointer
together. The storage insert is staged before that CAS. A rejected CAS leaves
the current publication untouched; unreferenced staged bytes are deleted when
possible. On successful republish or revoke, the previous origin artifact is
deleted. A Worker interruption can leave unreachable staged bytes for periodic
origin cleanup, not an accessible public PDF.

`GET /api/public/:slug` advertises `pdfUrl` only if an artifact exists.
`GET /api/public/:slug/pdf?revision=N` checks the current publication before
any cache lookup. Old revision URLs, old slugs, and revoked links cannot access
warm cached bytes through the Worker. The internal [Workers Cache API](https://developers.cloudflare.com/workers/runtime-apis/cache/)
key includes the immutable artifact ID and revision. Successful publish warms
the local data center; elsewhere a miss fills on first view. The public route
returns `private, no-store` to prevent a browser or downstream cache from
replaying bytes after revocation. Keep any front-door cache rule from overriding
that header, and don't route the internal cache-key namespace to static assets.
A person who already downloaded the PDF retains that copy.

Old public resumes without artifacts keep their HTML reader and local export
fallback. Republish to add the CDN artifact. No backfill, new bucket, production
binding change, or PDF uploads from unsaved drafts are required. For materially
larger PDFs/traffic, move private origin object storage to R2 without exposing
bucket URLs.

## Test

`node --test server/published-pdf.test.mjs server/integration.test.mjs`
tests exact published bytes, cache warming/hits, version pinning, failure
without overwriting the old copy, private owner scope, legacy behavior, limits,
and revocation with a deliberately warm cache on synthetic resumes. A deployed
preview and repeat request are still required to verify a live Cloudflare hit
(inspect `X-Resume-PDF-Cache: HIT` in the PDF response).
