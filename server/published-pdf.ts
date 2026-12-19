import { Buffer } from "node:buffer";
import type { ResumeDatabase } from "./contracts.ts";

// Keep the decoded BLOB comfortably below D1's 2 MB row limit.
export const maxPublishedPdfBytes = 1_500_000;
export const maxPublishedPdfBase64 = 4 * Math.ceil(maxPublishedPdfBytes / 3);

export function publishedPdfBytes(value: string): Uint8Array<ArrayBuffer> {
  if (value.length > maxPublishedPdfBase64 || !/^[a-zA-Z0-9+/]+={0,2}$/u.test(value) ||
      value.length % 4) throw Error("Publish requires a valid PDF under 1.5 MB");
  const decoded = Buffer.from(value, "base64");
  if (decoded.length > maxPublishedPdfBytes || decoded.subarray(0, 5).toString("latin1") !== "%PDF-" ||
      !decoded.subarray(Math.max(0, decoded.length - 1024)).toString("latin1").trimEnd().endsWith("%%EOF"))
    throw Error("Publish requires a valid PDF under 1.5 MB");
  return decoded;
}

export type PdfEdge = { cache: Pick<Cache, "match" | "put">; waitUntil?: (promise: Promise<unknown>) => void };

type Publication = {
  data: string;
  artifact: string | null;
  revision: number;
};

export async function currentPublication(db: ResumeDatabase, slug: string) {
  return db.prepare(`
    SELECT r.data, p.revision, a.id AS artifact
      FROM publications p
      JOIN revisions r ON r.uid=p.uid AND r.draft=p.draft AND r.revision=p.revision
      JOIN workspaces w ON w.uid=p.uid
      JOIN json_each(w.data, '$.drafts') d ON json_extract(d.value, '$.id')=p.draft
      LEFT JOIN published_pdf_artifacts a
        ON a.id=json_extract(d.value, '$.publishedPdfId')
        AND a.uid=p.uid AND a.draft=p.draft AND a.revision=p.revision
      WHERE p.slug=?
  `).bind(slug).first<Publication>();
}

export async function warmPublishedPdf(
  db: ResumeDatabase, origin: string, slug: string, edge: PdfEdge,
) {
  const publication = await currentPublication(db, slug);
  if (publication?.artifact) await publicPdf(
    new Request(new URL("/api/public/" + slug + "/pdf", origin)), db, publication, edge.cache,
  );
}

export async function publicPdf(
  request: Request,
  db: ResumeDatabase,
  publication: Publication,
  cache?: Pick<Cache, "match" | "put">,
  waitUntil?: (promise: Promise<unknown>) => void,
) {
  if (!publication.artifact) return new Response(null, {
    status: 404, headers: { "Cache-Control": "private, no-store" },
  });

  // CDN cache is internal and addressed by immutable artifact ID and revision.
  // The public handler must check the live publication before calling this.
  const cacheUrl = new URL(request.url);
  cacheUrl.pathname = "/api/__resume-pdf-edge/" + publication.revision + "/" + publication.artifact;
  cacheUrl.search = "";
  const cacheKey = new Request(cacheUrl);
  const headers = {
    "Content-Type": "application/pdf",
    "Content-Disposition": 'inline; filename="resume.pdf"',
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "frame-ancestors 'self'; base-uri 'none'; form-action 'none'",
    "Cross-Origin-Resource-Policy": "same-origin",
    "Referrer-Policy": "no-referrer",
    "X-Robots-Tag": "noindex",
    // Downstream browsers and proxies must not reuse bytes after revocation.
    "Cache-Control": "private, no-store",
  };
  if (request.method === "HEAD") return new Response(null, { headers });
  const cached = await cache?.match(cacheKey).catch(() => undefined);
  if (cached) return new Response(cached.body, { headers: { ...headers, "X-Resume-PDF-Cache": "HIT" } });
  const row = await db.prepare("SELECT pdf FROM published_pdf_artifacts WHERE id=?")
    .bind(publication.artifact).first<{ pdf: number[] | Uint8Array }>();
  if (!row) return new Response(null, { status: 404, headers: { "Cache-Control": headers["Cache-Control"] } });
  const bytes = new Uint8Array(row.pdf);
  if (cache) {
    const response = new Response(bytes, { headers: { ...headers, "Cache-Control": "public, max-age=86400" } });
    const op = cache.put(cacheKey, response).catch(() => {});
    if (waitUntil) waitUntil(op);
    else await op;
  }
  return new Response(bytes, { headers: { ...headers, "X-Resume-PDF-Cache": cache ? "MISS" : "DISABLED" } });
}
