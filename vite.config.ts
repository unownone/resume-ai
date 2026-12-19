import { defineConfig } from "vite";
import { handle } from "./server/worker.ts";
import { database } from "./server/local-db.ts";

export default defineConfig({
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
        if (!path || !/^\/(api\/|oauth\/|\.well-known\/|mcp$)/.test(path))
          return next();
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
          }), { DB }, true);
          res.writeHead(r.status, Object.fromEntries(r.headers));
          res.end(Buffer.from(await r.arrayBuffer()));
        } catch (error) {
          next(error);
        }
      });
    },
  }],
});
