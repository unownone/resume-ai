import type { WorkerDatabase } from "./contracts.ts";
import { startupSchema } from "./startup-schema.generated.ts";

type SchemaRow = { type: string; name: string; sql: string };
const query = "SELECT type,name,sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%'";

// Match SQLite's canonical DDL without treating whitespace, SQL keyword case
// or comments as drift. Quoted values stay exact (notably trigger predicates).
export function normalizeDDL(sql: string): string {
  const tokens = sql.match(/'(?:''|[^'])*'|"(?:\"\"|[^"])*"|--[^\n]*|\/\*[\s\S]*?\*\/|[A-Za-z_][A-Za-z_0-9]*|\d+|[^\s]/g) ?? [];
  return JSON.stringify(tokens.filter(t => t !== ";" && !t.startsWith("--") && !t.startsWith("/*"))
    .map(t => t.startsWith("'") || t.startsWith('"') ? t : t.toLowerCase()));
}

function compare(rows: SchemaRow[], production: boolean, complete: boolean) {
  const actual = new Map(rows.map(row => [row.name.toLowerCase(), row]));
  if (production && actual.has("review_calibration_runs")) throw Error("Operator-only schema on production");
  const missing: typeof startupSchema[number][] = [];
  for (const expected of startupSchema) {
    const row = actual.get(expected.name.toLowerCase());
    if (!row) {
      if (complete) throw Error("Incomplete startup schema: " + expected.name);
      missing.push(expected);
    } else if (row.type !== expected.type || normalizeDDL(row.sql) !== normalizeDDL(expected.sql)) {
      throw Error("Startup schema drift: " + expected.name);
    }
  }
  return missing;
}

function idempotentDDL(sql: string): string {
  const ddl = sql.replace(/^CREATE ((?:UNIQUE )?INDEX|TABLE|TRIGGER) /i, "CREATE $1 IF NOT EXISTS ");
  if (ddl === sql) throw Error("Unsupported startup DDL");
  return ddl;
}

// D1 batch is one transaction. Concurrent cold requests may see the same
// missing objects: each executes only idempotent CREATEs, then rechecks the
// actual schema. No cross-request promise is shared (Workers I/O ownership).
// The immutable manifest, not request arguments or an external API, supplies
// every statement. Read/write access is restricted to the existing binding.
export class StartupSchemaGate {
  private readonly ready = new WeakSet<WorkerDatabase>();
  private readonly productionReady = new WeakSet<WorkerDatabase>();

  async ensure(db: WorkerDatabase, production: boolean): Promise<void> {
    const ready = production ? this.productionReady : this.ready;
    if (ready.has(db)) return;
    const read = async () => (await db.prepare(query).all<SchemaRow>()).results;
    const missing = compare(await read(), production, false);
    if (missing.length) {
      // Never overwrite conflicting DDL; D1 batch rolls back on failure.
      await db.batch(missing.map(object => db.prepare(idempotentDDL(object.sql))));
      compare(await read(), production, true);
    }
    ready.add(db);
  }
}

export const startupSchemaGate = new StartupSchemaGate();

export function schemaUnavailable(): Response {
  return Response.json({error:"SCHEMA_UNAVAILABLE"}, {
    status:503, headers:{"Cache-Control":"no-store","Retry-After":"5"},
  });
}
