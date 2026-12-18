import { handle } from "./server/worker.mjs";
import { database } from "./server/local-db.mjs";
export default {
  server: {
    headers: {
      "Content-Security-Policy": "frame-ancestors 'none'",
      "Referrer-Policy": "no-referrer",
    },
  },
  plugins: [
    {
      name: "local",
      configureServer(server) {
        const DB = database(process.env.RESUME_DB || "local.sqlite");
        server.middlewares.use(async (req, res, next) => {
          if (!/^\/(api\/|oauth\/|\.well-known\/|mcp$)/.test(req.url))
            return next();
          try {
            const body = [];
            for await (const chunk of req) body.push(chunk);
            const r = await handle(
              new Request("http://" + req.headers.host + req.url, {
                method: req.method,
                headers: req.headers,
                body: body.length ? Buffer.concat(body) : undefined,
              }),
              { DB },
              true,
            );
            res.writeHead(r.status, Object.fromEntries(r.headers));
            res.end(Buffer.from(await r.arrayBuffer()));
          } catch (e) {
            next(e);
          }
        });
      },
    },
  ],
};
