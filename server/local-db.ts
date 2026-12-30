import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import type { ResumeDatabase, ResumeStatement, SqlValue } from "./contracts.ts";

interface LocalDatabase extends ResumeDatabase {
  exec(sql: string): void;
  batch(statements: ResumeStatement[]): Promise<unknown>;
}

type LocalStatement = ResumeStatement & { sql: string; values: SqlValue[] };

export function database(path = ":memory:"): LocalDatabase {
  const db = new DatabaseSync(path, { timeout: 5_000 });
  for (const file of [
    "schema",
    "oauth",
    "../migrations/0002_review_ledger",
    "../migrations/0003_review_usage",
    "../migrations/0004_review_guest_trials",
    "../migrations/0005_review_job_progress",
    "../migrations/0006_local_review_results",
    "../migrations/0007_review_feedback_events",
    "../migrations/0008_review_tags",
    "../migrations/0009_knowledge_graph",
    "../migrations/0010_private_feedback",
  ])
    db.exec(
      readFileSync(new URL("./" + file + ".sql", import.meta.url), "utf8"),
    );

  return {
    exec: (sql) => db.exec(sql),
    async batch(statements) {
      db.exec("BEGIN IMMEDIATE");
      try {
        const results = statements.map((statement) => {
          const item = statement as LocalStatement;
          const stmt = db.prepare(item.sql);
          const result = stmt.run(...item.values);
          return { success: true, meta: result };
        });
        db.exec("COMMIT");
        return results;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
    prepare(sql): ResumeStatement {
      function bind(...values: SqlValue[]): ResumeStatement {
        const stmt = db.prepare(sql);
        return Object.assign(
          {
            bind,
            // The SQL projection determines its row shape, as it does in D1.
            first: async <T>() =>
              (stmt.get(...values) as T | undefined) ?? null,
            run: async () => ({ meta: stmt.run(...values), success: true }),
            all: async <T>() => ({ results: stmt.all(...values) as T[] }),
          },
          { sql, values },
        ) as LocalStatement;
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
