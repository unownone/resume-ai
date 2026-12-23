import { readFile } from "node:fs/promises";
import { sitePage } from "./server/pages.ts";
import { siteRoute } from "./web/routes.ts";
import { defineConfig } from "vite";
import { handle } from "./server/worker.ts";
import { isPortableFontAsset } from "./packages/latex/portable-fonts.ts";
import { database } from "./server/local-db.ts";

export default defineConfig({
  cacheDir: process.env.RESUME_VITE_CACHE || undefined,
  build: {
    rolldownOptions: {
      onwarn(warning, warn) {
        // This bundle targets browsers only. There are no server components.
        if (warning.code === "MODULE_LEVEL_DIRECTIVE" && warning.message.includes("use client")) return;
        warn(warning);
      },
    },
  },
  server: {
    headers: {
      "Content-Security-Policy": "frame-ancestors 'none'",
      "Referrer-Policy": "no-referrer",
    },
  },
  plugins: [{
    name: "isolate-resume-paper",
    enforce: "pre",
    transform(css, id) {
      // Keep Destiny's reset and utilities outside user-authored documents.
      if (id.endsWith("/@unownone/destiny/dist/style.css")) {
        return css.replace("@scope (.destiny) {", "@scope (.destiny) to (.resume-sheet) {");
      }
    },
  }, {
    name: "local",
    configureServer(server) {
      const DB = database(process.env.RESUME_DB || "local.sqlite");
      server.middlewares.use(async (req, res, next) => {
        const path = req.url;
        if (!path) return next();
        if (!/^\/(api\/|oauth\/|\.well-known\/|mcp$)/.test(path)) {
          const url = new URL("http://" + req.headers.host + path);
          if (siteRoute(url).kind === "missing" && (/\.[a-z0-9]+$/iu.test(url.pathname) ||
            /^\/(?:@|web\/|node_modules\/)/u.test(url.pathname))) return next();
          if (req.method !== "GET" && req.method !== "HEAD") return next();
          try {
            const result = await sitePage(new Request(url, { method: req.method }), async () =>
              server.transformIndexHtml(path, await readFile(new URL("./index.html", import.meta.url), "utf8")),
            async (slug) => {
              const response = await handle(new Request(new URL("/api/public/" + slug, url)), { DB }, true);
              return response.ok ? response.json() : undefined;
            });
            res.writeHead(result.status, Object.fromEntries(result.headers));
            res.end(Buffer.from(await result.arrayBuffer()));
          } catch (error) { next(error); }
          return;
        }
        try {
          const chunks: Buffer[] = [];
          for await (const chunk of req) {
            if (Buffer.isBuffer(chunk)) chunks.push(chunk);
            else if (typeof chunk === "string") chunks.push(Buffer.from(chunk));
            else throw new TypeError("Unexpected request chunk");
          }
          const headers = new Headers();
          for (const [key, value] of Object.entries(req.headers)) {
            if (typeof value === "string") headers.set(key, value);
            else if (value) for (const part of value) headers.append(key, part);
          }
          const r = await handle(new Request("http://" + req.headers.host + path, {
            method: req.method,
            headers,
            body: chunks.length ? new Uint8Array(Buffer.concat(chunks)) : undefined,
          }), {
            DB,
            ASSETS:{async fetch(request){
              const path=new URL(request.url).pathname;
              if(!isPortableFontAsset(path))return new Response(null,{status:404});
              return new Response(new Uint8Array(await readFile(new URL("./public"+path,import.meta.url))));
            }},
            JOBOS_RESUME_TRANSFER_ORIGINS: process.env.JOBOS_RESUME_TRANSFER_ORIGINS,
            JOBOS_RESUME_TRANSFER_SECRET: process.env.JOBOS_RESUME_TRANSFER_SECRET,
          }, true);
          res.writeHead(r.status, Object.fromEntries(r.headers));
          res.end(Buffer.from(await r.arrayBuffer()));
        } catch (error) {
          next(error);
        }
      });
    },
  }],
});
