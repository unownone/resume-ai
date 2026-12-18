import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
export function database(path = ":memory:") {
  const db = new DatabaseSync(path);
  for (const file of ["schema", "oauth"])
    db.exec(
      readFileSync(new URL("./" + file + ".sql", import.meta.url), "utf8"),
    );
  return {
    exec: (s) => db.exec(s),
    prepare: (sql) => {
      function bind(...args) {
        const stmt = db.prepare(sql);
        return {
          bind,
          first: async () => stmt.get(...args) ?? null,
          run: async () => ({ meta: stmt.run(...args), success: true }),
          all: async () => ({ results: stmt.all(...args) }),
        };
      }
      return {
        bind,
        first: () => bind().first(),
        run: () => bind().run(),
        all: () => bind().all(),
      };
    },
  };
}
