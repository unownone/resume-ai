import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  Worker,
  isMainThread,
  parentPort,
  workerData,
} from "node:worker_threads";
import { database } from "./local-db.ts";
import { getReviewBalance, reserveReview } from "./review-ledger.ts";

const now = Date.UTC(2026, 11, 28, 12);
const principalId = "synthetic_account_01";
if (!isMainThread) {
  const { path, key, digest } = workerData;
  const db = database(path);
  db.exec("PRAGMA busy_timeout=5000");
  parentPort.postMessage("ready");
  await once(parentPort, "message");
  try {
    const result = await reserveReview(
      db,
      {
        principalKind: "account",
        principalId,
        idempotencyKey: "request_key_0000_" + key,
        requestDigest: "request_digest_00_" + digest,
        canonicalKey: "review_key_00000_" + digest,
      },
      { now },
    );
    parentPort.postMessage(result);
  } catch (error) {
    parentPort.postMessage({ error: error.message });
  }
} else {
  for (const mode of ["distinct", "same-key", "same-content"]) {
    test(
      "six SQLite connections contend for one account: " + mode,
      { timeout: 30000 },
      async (t) => {
        const dir = mkdtempSync(join(tmpdir(), "review-race-"));
        const path = join(dir, "test.sqlite");
        const db = database(path);
        db.exec("PRAGMA journal_mode=WAL");
        const workers = [];
        t.after(async () => {
          await Promise.all(workers.map((w) => w.terminate()));
          rmSync(dir, { recursive: true, force: true });
        });
        // Finish connection/schema setup before releasing the barrier.
        for (let i = 0; i < 6; i++) {
          const worker = new Worker(new URL(import.meta.url), {
            workerData: {
              path,
              key: mode === "same-key" ? 0 : i,
              digest: mode === "distinct" ? i : 0,
            },
          });
          workers.push(worker);
          assert.deepEqual(await once(worker, "message"), ["ready"]);
        }
        const pending = workers.map((w) => once(w, "message"));
        for (const worker of workers) worker.postMessage("start");
        const rows = (await Promise.all(pending)).flat();
        const expected = mode === "distinct" ? 5 : 1;
        assert.deepEqual(
          rows.filter((r) => r.error).map((r) => r.error),
          mode === "distinct" ? ["INSUFFICIENT_CREDITS"] : [],
        );
        assert.equal(rows.filter((r) => r.leaseToken).length, expected);
        assert.equal(
          new Set(rows.filter((r) => r.jobId).map((r) => r.jobId)).size,
          expected,
        );
        assert.equal(
          (await getReviewBalance(db, principalId, "account", now)).available,
          5 - expected,
        );
        const events = await db
          .prepare(
            "SELECT count(*) AS n FROM review_credit_events WHERE kind='reserve'",
          )
          .bind()
          .first();
        assert.equal(events.n, expected);
      },
    );
  }
}
