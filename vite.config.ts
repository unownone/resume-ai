import { defineConfig } from "vite";
import { handle } from "./server/worker.ts";
import { database } from "./server/local-db.ts";

export default defineConfig({
  server: {
    headers: {
      "Content-Security-Policy": "frame-ancestors 'none'",
      "Referrer-Policy": "no-referrer",
    },
  },
  plugins: [{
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
