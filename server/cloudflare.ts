import { handle } from "./worker.ts";
import { firebaseAuthHelper } from "./firebase-auth-helper.ts";
import workspace from "./schema.sql";
import oauth from "./oauth.sql";
import type { WorkerDatabase, WorkerEnvironment } from "./contracts.ts";

// Each top-level CREATE starts a statement. Keep trigger bodies intact.
const statements = [workspace, oauth].flatMap(source =>
  source.replace(/^--.*$/gm, "").trim().split(/\n(?=CREATE )/)
);
const names = statements.map((sql) => {
  const name = sql.match(/^CREATE (?:TABLE|INDEX|TRIGGER) IF NOT EXISTS (\w+)/)?.[1];
  if (!name) throw new Error("Unrecognized bundled schema statement");
  return name;
});
let ready = false;

async function initialize(db: WorkerDatabase): Promise<void> {
  const placeholders = names.map(() => "?").join(",");
  const row = await db.prepare(
    `SELECT count(*) AS n FROM sqlite_master WHERE name IN (${placeholders})`
  ).bind(...names).first<{ n: number }>();
  if (row?.n !== names.length) {
    await db.batch(statements.map(sql => db.prepare(sql)));
  }
  ready = true;
}

export default {
  async fetch(req: Request, env: WorkerEnvironment<WorkerDatabase>): Promise<Response> {
    const auth = await firebaseAuthHelper(req, env.FIREBASE_PROJECT);
    if (auth) return auth;
    if (!ready) await initialize(env.DB);
    return handle(req, env);
  },
};
