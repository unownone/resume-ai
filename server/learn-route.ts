export type AssetFetcher = {
  fetch(request: Request): Promise<Response>;
};

export function isLearnPath(pathname: string): boolean {
  return pathname === "/learn" || pathname.startsWith("/learn/");
}

export async function learnAssetResponse(
  req: Request,
  assets: AssetFetcher
): Promise<Response | null> {
  const url = new URL(req.url);
  if (!isLearnPath(url.pathname)) return null;
  if (req.method !== "GET" && req.method !== "HEAD") {
    return new Response(null, { status: 405, headers: { Allow: "GET, HEAD" } });
  }
  // Canonical trailing-slash redirects for extensionless Learn routes, preserving query strings.
  const hasExtension = /\.[A-Za-z0-9]+$/u.test(url.pathname);
  if (!hasExtension && !url.pathname.endsWith("/")) {
    return Response.redirect(new URL(url.pathname + "/" + url.search, url), 308);
  }
  const res = await assets.fetch(req);
  if (res.status !== 404) return res;
  const fallback = await assets.fetch(new Request(new URL("/learn/404.html", url)));
  if (fallback.ok) {
    const headers = new Headers(fallback.headers);
    headers.set("Content-Type", "text/html; charset=utf-8");
    headers.set("X-Robots-Tag", "noindex, nofollow");
    return new Response(req.method === "HEAD" ? null : await fallback.arrayBuffer(), {
      status: 404,
      headers,
    });
  }
  return new Response("Not found", {
    status: 404,
    headers: { "Content-Type": "text/plain; charset=utf-8", "X-Robots-Tag": "noindex, nofollow" },
  });
}
