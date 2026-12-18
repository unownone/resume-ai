const paths = new Set([
  "/__/auth/handler",
  "/__/auth/handler.js",
  "/__/auth/experiments.js",
  "/__/auth/iframe",
  "/__/auth/iframe.js",
  "/__/auth/links",
  "/__/auth/links.js",
  "/__/firebase/init.json",
]);

// Firebase's documented same-origin auth-helper proxy (not a general proxy).
// Return null when the request belongs to the rest of the application.
export async function firebaseAuthHelper(
  request: Request,
  project: string | undefined,
  fetchUpstream: typeof fetch = fetch,
): Promise<Response | null> {
  const incoming = new URL(request.url);
  const path = incoming.pathname;
  if (!path.startsWith("/__/auth/") && path !== "/__/firebase/init.json") {
    return null;
  }
  if (!paths.has(path)) {
    return new Response("Not found", { status: 404 });
  }
  if (request.method !== "GET" && request.method !== "POST") {
    return new Response("Method not allowed", {
      status: 405,
      headers: { Allow: "GET, POST" },
    });
  }
  if (!/^[a-z][a-z0-9-]{4,29}$/.test(project || "")) {
    return new Response("Sign-in is unavailable", { status: 503 });
  }

  const upstream = new URL(path, `https://${project}.firebaseapp.com`);
  upstream.search = incoming.search;
  const headers = new Headers();
  for (const key of ["accept", "accept-language", "content-type"]) {
    const value = request.headers.get(key);
    if (value) headers.set(key, value);
  }
  try {
    const result = await fetchUpstream(upstream, {
      method: request.method,
      headers,
      body: request.method === "POST" ? request.body : undefined,
      redirect: "manual",
    });
    const output = new Headers(result.headers);
    output.delete("set-cookie");
    output.set("cache-control", "private, no-store");
    return new Response(result.body, { status: result.status, headers: output });
  } catch {
    return new Response("Sign-in is temporarily unavailable", { status: 502 });
  }
}
