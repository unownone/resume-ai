import { isHistoricalFontAsset } from "./packages/fonts/historical.ts";
import { readFile, readdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { isLearnPath, isTemplatePath } from "./server/learn-route.ts";
import { templateDownloadResponse } from "./server/template-download.ts";
import { sitePage } from "./server/pages.ts";
import { siteRoute } from "./web/routes.ts";
import { defineConfig, type ViteDevServer } from "vite";
import { resolve } from "node:path";
import { handle } from "./server/worker.ts";
import { isPortableFontAsset } from "./packages/latex/portable-fonts.ts";
import { database } from "./server/local-db.ts";
import { posthogClientDefine } from "./posthog-build-env.ts";

/** Local SQLite/fixture API only. Shared with opt-in prebuilt browser tests. */
function configureLocal(
  server: Pick<ViteDevServer,"middlewares">, dbPath:string, assetRoot:string,
  readIndex:(path:string)=>Promise<string>,
) {
      const DB = database(dbPath);
      server.middlewares.use(async (req, res, next) => {
        const path = req.url;
        if (!path) return next();
        if (!/^\/(api\/|oauth\/|\.well-known\/|mcp$)/.test(path)) {
          const url = new URL("http://" + req.headers.host + path);
          if(url.pathname.startsWith("/template-assets/")){
            const result=await templateDownloadResponse(new Request(url,{method:req.method}),{fetch:async request=>{
              const file=resolve(assetRoot,"."+new URL(request.url).pathname);
              if(!file.startsWith(resolve(assetRoot)+"\/")||!existsSync(file))return new Response(null,{status:404});
              return new Response(new Uint8Array(await readFile(file)));
            }});
            if(result){res.writeHead(result.status,Object.fromEntries(result.headers));res.end(Buffer.from(await result.arrayBuffer()));return;}
          }
          if (isLearnPath(url.pathname)||isTemplatePath(url.pathname)) {
            if (req.method !== "GET" && req.method !== "HEAD") {
              res.writeHead(405, { Allow: "GET, HEAD" });
              res.end();
              return;
            }
            const hasExt = /\.[a-z0-9]+$/iu.test(url.pathname);
            if (!hasExt && !url.pathname.endsWith("/")) {
              res.writeHead(308, { Location: url.pathname + "/" + url.search });
              res.end();
              return;
            }
            const area=isTemplatePath(url.pathname)?"templates":"learn";
            const baseDir = existsSync(resolve(assetRoot, area+"/index.html"))
              ? assetRoot
              : resolve(process.cwd(), ".astro-learn-output");
            const rel = hasExt ? url.pathname.slice(1) : url.pathname.slice(1) + "index.html";
            const file = resolve(baseDir, rel);
            if (existsSync(file) && file.startsWith(baseDir) && !(area==="templates"&&url.pathname==="/templates/404/")) {
              const ext = file.slice(file.lastIndexOf(".")).toLowerCase();
              const mime: Record<string, string> = {
                ".html": "text/html; charset=utf-8",
                ".xml": "application/xml; charset=utf-8",
                ".css": "text/css; charset=utf-8",
                ".js": "application/javascript; charset=utf-8",
                ".png": "image/png",
                ".svg": "image/svg+xml",
                ".webp": "image/webp",
                ".jpg": "image/jpeg",
                ".woff2": "font/woff2",
              };
              res.writeHead(200, { "Content-Type": mime[ext] || "application/octet-stream", ...(area==="templates"&&url.search?{"X-Robots-Tag":"noindex, follow"}:{}) });
              res.end(req.method === "HEAD" ? undefined : await readFile(file));
              return;
            }
            const notFound = resolve(baseDir, area==="templates"?"templates/404/index.html":"learn/404.html");
            res.writeHead(404, { "Content-Type": "text/html; charset=utf-8", "X-Robots-Tag": "noindex, nofollow" });
            res.end(req.method === "HEAD" ? undefined : existsSync(notFound) ? await readFile(notFound) : "Not found");
            return;
          }
          if (siteRoute(url).kind === "missing" && (/\.[a-z0-9]+$/iu.test(url.pathname) ||
            /^\/(?:@|web\/|node_modules\/)/u.test(url.pathname))) return next();
          if (req.method !== "GET" && req.method !== "HEAD") return next();
          try {
            const result = await sitePage(new Request(url, { method: req.method }), async () =>
              readIndex(path),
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
              if(!isPortableFontAsset(path)&&!isHistoricalFontAsset(path))return new Response(null,{status:404});
              return new Response(new Uint8Array(await readFile(resolve(assetRoot,"."+path))));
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
}

export default defineConfig(({ command, mode }) => ({
  cacheDir: process.env.RESUME_VITE_CACHE || undefined,
  define: posthogClientDefine({
    root: resolve("."),
    mode,
    command,
    processEnv: process.env,
  }),
  // PDF.js is loaded inside a lazy worker; prebundle its host module before
  // the user starts the strictly timed local read, not on first worker fetch.
  optimizeDeps: { include: ["pdfjs-dist"] },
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
  preview: {headers:{"Content-Security-Policy":"frame-ancestors 'none'","Referrer-Policy":"no-referrer"}},
  plugins: [{
    name: "learn-samples",
    resolveId(id) {
      if (id === "virtual:learn-samples") return "\0virtual:learn-samples";
    },
    async load(id) {
      if (id !== "\0virtual:learn-samples") return;
      const dir = resolve(process.cwd(), "content/learn/samples");
      const out: Record<string, unknown> = {};
      if (existsSync(dir)) {
        const files = (await readdir(dir)).filter((f) => f.endsWith(".json")).sort();
        for (const file of files) {
          const slug = file.slice(0, -5);
          if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(slug)) continue;
          const entry = JSON.parse(await readFile(resolve(dir, file), "utf8"));
          if (entry?.status !== "published") continue;
          const design = typeof entry.designJson === "string" ? JSON.parse(entry.designJson) : entry.design;
          const children = typeof entry.childrenJson === "string" ? JSON.parse(entry.childrenJson) : entry.children;
          if (!design || typeof design.font !== "string" || !Array.isArray(children) || !children.length) continue;
          out[slug] = {
            slug,
            title: entry.title || entry.roleLabel,
            status: "published",
            roleLabel: String(entry.roleLabel || "").trim(),
            careerStage: String(entry.careerStage || "").trim(),
            draftName: String(entry.draftName || "").trim(),
            description: String(entry.description || "").trim(),
            provenance: String(entry.provenance || "").trim(),
            rights: String(entry.rights || "").trim(),
            design,
            children,
          };
        }
      }
      return `export default ${JSON.stringify(out)};`;
    },
  }, {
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
      configureLocal(server, process.env.RESUME_DB || "local.sqlite",
        resolve(server.config.root,"public"), async path=>server.transformIndexHtml(path,
          await readFile(new URL("./index.html",import.meta.url),"utf8")));
    },
    configurePreviewServer(server) {
      // Never add demo auth to an ordinary preview or any production deployment.
      if(process.env.RESUME_BUILT_UI!=="1")return;
      if(server.config.preview.host!=="127.0.0.1"||!process.env.RESUME_DB||existsSync(process.env.RESUME_DB))
        throw Error("Built UI tests require explicit loopback and a fresh synthetic database.");
      const out=resolve(server.config.root,server.config.build.outDir);
      configureLocal(server,process.env.RESUME_DB,out,()=>readFile(resolve(out,"index.html"),"utf8"));
    },
  }],
}));
