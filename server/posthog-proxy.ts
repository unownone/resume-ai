const API_HOST = "eu.i.posthog.com";
const ASSET_HOST = "eu-assets.i.posthog.com";
const PREFIX = "/ingest";

const ALLOWED_PREFIXES = [
  "/static/",
  "/array/",
  "/e",
  "/i/v0/",
  "/i/v1/",
  "/batch",
  "/capture",
  "/engage",
  "/flags",
  "/decide",
  "/s/",
  "/config",
];

function allowedPath(pathname: string): boolean {
  return ALLOWED_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(prefix.endsWith("/") ? prefix : prefix + "/") || pathname === prefix.replace(/\/$/u, ""));
}

function stripAppCredentials(headers: Headers): Headers {
  const next = new Headers(headers);
  next.delete("cookie");
  next.delete("Cookie");
  const authorization = next.get("authorization") ?? "";
  if (!/^Bearer ph[csx]_/u.test(authorization)) next.delete("authorization");
  next.delete("x-firebase-token");
  return next;
}

export function isPosthogProxyPath(pathname: string): boolean {
  return pathname === PREFIX || pathname.startsWith(PREFIX + "/");
}

/** First-party reverse proxy to PostHog EU. Rejects unknown paths and never forwards app cookies. */
export async function posthogProxyResponse(req: Request): Promise<Response> {
  const url = new URL(req.url);
  if (!isPosthogProxyPath(url.pathname)) return new Response("Not found", { status: 404 });
  if (req.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: { Allow: "GET, POST, HEAD, OPTIONS" },
    });
  }
  if (req.method !== "GET" && req.method !== "POST" && req.method !== "HEAD") {
    return new Response("Method not allowed", { status: 405, headers: { Allow: "GET, POST, HEAD, OPTIONS" } });
  }

  const upstreamPath = url.pathname.slice(PREFIX.length) || "/";
  if (!allowedPath(upstreamPath)) return new Response("Not found", { status: 404 });

  const asset = upstreamPath.startsWith("/static/") || upstreamPath.startsWith("/array/");
  const target = "https://" + (asset ? ASSET_HOST : API_HOST) + upstreamPath + url.search;
  const headers = stripAppCredentials(req.headers);
  headers.set("Host", asset ? ASSET_HOST : API_HOST);
  const ip = req.headers.get("CF-Connecting-IP");
  if (ip) headers.set("X-Forwarded-For", ip);

  const upstream = await fetch(target, {
    method: req.method,
    headers,
    body: req.method === "GET" || req.method === "HEAD" ? null : await req.arrayBuffer(),
    redirect: "manual",
  });
  return new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: upstream.headers,
  });
}
