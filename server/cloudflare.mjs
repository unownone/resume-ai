import { handle } from "./worker.mjs";
import { firebaseAuthHelper } from "./firebase-auth-helper.mjs";
import workspace from "./schema.sql";
import oauth from "./oauth.sql";

// Each top-level CREATE starts a statement. Keep trigger bodies intact.
const statements = [workspace, oauth].flatMap(source =>
  source.replace(/^--.*$/gm, "").trim().split(/\n(?=CREATE )/)
);
const names = statements.map(sql =>
  sql.match(/^CREATE (?:TABLE|INDEX|TRIGGER) IF NOT EXISTS (\w+)/)[1]
);
let ready = false;

async function initialize(db) {
  const placeholders = names.map(() => "?").join(",");
  const row = await db.prepare(
    `SELECT count(*) AS n FROM sqlite_master WHERE name IN (${placeholders})`
  ).bind(...names).first();
  if (row.n !== names.length) {
    await db.batch(statements.map(sql => db.prepare(sql)));
  }
  ready = true;
}

export default {
  async fetch(req, env) {
    const auth = await firebaseAuthHelper(req, env.FIREBASE_PROJECT);
    if (auth) return auth;
    if (!ready) await initialize(env.DB);
    return handle(req, env);
  },
};
