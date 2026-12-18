import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import type { ResumeDatabase, ResumeStatement, SqlValue } from "./contracts.ts";

interface LocalDatabase extends ResumeDatabase {
  exec(sql: string): void;
}

export function database(path = ":memory:"): LocalDatabase {
  const db = new DatabaseSync(path);
  for (const file of ["schema", "oauth"])
    db.exec(
      readFileSync(new URL("./" + file + ".sql", import.meta.url), "utf8"),
    );

  return {
    exec: (sql) => db.exec(sql),
    prepare(sql): ResumeStatement {
      function bind(...values: SqlValue[]): ResumeStatement {
        const stmt = db.prepare(sql);
        return {
          bind,
          // The SQL projection determines its row shape, as it does in D1.
          first: async <T>() => (stmt.get(...values) as T | undefined) ?? null,
          run: async () => ({ meta: stmt.run(...values), success: true }),
          all: async <T>() => ({ results: stmt.all(...values) as T[] }),
        };
      }
      return {
        bind,
        first: <T>() => bind().first<T>(),
        run: () => bind().run(),
        all: <T>() => bind().all<T>(),
      };
    },
  };
}
