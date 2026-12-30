import { calibrationPreview } from "./calibration-preview.ts";
import { sitePage } from "./pages.ts";
import { learnAssetResponse, templatePageResponse } from "./learn-route.ts";
import { templateDownloadResponse } from "./template-download.ts";
import { siteRoute } from "../web/routes.ts";
import { hostedReviewCapability } from "./review-hosted.ts";
import { handle, calibrationBodyless } from "./worker.ts";
import { runReviewMaintenance } from "./review-maintenance.ts";
import { firebaseAuthHelper } from "./firebase-auth-helper.ts";
import { startupSchemaGate, schemaUnavailable } from "./startup-schema.ts";
import type { WorkerDatabase, WorkerEnvironment } from "./contracts.ts";
import { isPosthogProxyPath, posthogProxyResponse } from "./posthog-proxy.ts";

export default {
  async scheduled(controller: {scheduledTime:number},env:WorkerEnvironment<WorkerDatabase>) {
    // No cron is registered by this code. Explicit staging/production
    // configuration approval is required before the flag and schedule.
    if(env.REVIEW_MAINTENANCE_ENABLED !== "true")return;
    await startupSchemaGate.ensure(env.DB, env.FIREBASE_PROJECT === "jobos-509314");
    await runReviewMaintenance(env.DB,Date.now());
  },
  async fetch(req: Request, env: WorkerEnvironment<WorkerDatabase> & { ASSETS: { fetch(request: Request): Promise<Response> } }, ctx?: { waitUntil(promise: Promise<unknown>): void }): Promise<Response> {
    const auth = await firebaseAuthHelper(req, env.FIREBASE_PROJECT);
    if (auth) return auth;
    const url = new URL(req.url);
    if (isPosthogProxyPath(url.pathname)) return posthogProxyResponse(req);
    // Capability cannot initialize schema, read DB or invoke a provider.
    if(url.pathname==="/api/reviews/capability")return hostedReviewCapability(req,env);
    if(url.pathname.startsWith("/api/reviews/guest/"))return handle(req,env,false);
    // Operator bodyless routes must never reach startupSchemaGate.ensure(), which can create schema.
    if (url.pathname === "/api/__review-calibration/diagnostic" || url.pathname === "/api/__review-calibration/preflight" || url.pathname === "/api/__review-calibration/run") return calibrationBodyless(req, env);
    if (url.pathname === "/__review-calibration" || url.pathname === "/api/__review-calibration") {
      const headers = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow" };
      if (!calibrationPreview(url, env)) return new Response("Not found", { status: 404, headers });
      if (url.pathname === "/__review-calibration") {
        if (req.method !== "GET") return new Response(null, { status: 405, headers });
        const shell = await env.ASSETS.fetch(new Request(new URL("/", url)));
        if (!shell.ok) return new Response(null, { status: 503, headers });
        return new Response(shell.body, { headers: { ...headers, "Content-Type": "text/html; charset=utf-8" } });
      }
    }
    if (/^\/(?:api(?:\/|$)|oauth\/|\.well-known\/|mcp$)/u.test(url.pathname)) {
      try { await startupSchemaGate.ensure(env.DB, env.FIREBASE_PROJECT === "jobos-509314"); }
      catch { return schemaUnavailable(); }
      const cache = (globalThis.caches as (CacheStorage & { default?: Cache }) | undefined)?.default;
      return handle(req, env, false, {
        cache: cache ?? { match: async () => undefined, put: async () => undefined },
        waitUntil: ctx && (promise => ctx.waitUntil(promise)),
      });
    }
    const learn = await learnAssetResponse(req, env.ASSETS);
    if (learn) return learn;
    const publicTemplate=await templatePageResponse(req,env.ASSETS);
    if(publicTemplate)return publicTemplate;
    const templateAsset=await templateDownloadResponse(req,env.ASSETS);
    if(templateAsset)return templateAsset;
    const route = siteRoute(url);
    if (route.kind === "missing" && /\.[A-Za-z0-9]+$/u.test(url.pathname) && url.pathname !== "/index.html") {
      return env.ASSETS.fetch(req);
    }
    if (url.pathname === "/index.html") return Response.redirect(new URL("/", url));
    // Page shell stays available; published resumes require the database.
    if (route.kind === "public") {
      try { await startupSchemaGate.ensure(env.DB, env.FIREBASE_PROJECT === "jobos-509314"); }
      catch { return schemaUnavailable(); }
    }
    return sitePage(req, async () => {
      const template = await env.ASSETS.fetch(new Request(new URL("/", url)));
      if (!template.ok) throw Error("App shell asset unavailable.");
      return template.text();
    }, async (slug) => {
      const response = await handle(new Request(new URL("/api/public/" + slug, url)), env);
      return response.ok ? response.json() : undefined;
    });
  },
};
