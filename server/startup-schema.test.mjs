import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { StartupSchemaGate, normalizeDDL } from "./startup-schema.ts";
import { startupSchema } from "./startup-schema.generated.ts";

class MemoryD1 {
  db = new DatabaseSync(":memory:");
  reads = 0; batches = 0; failBatch = false;
  prepare(sql) {
    return {
      sql,
      all: async () => { this.reads++; return {results:this.db.prepare(sql).all()}; },
    };
  }
  async batch(statements) {
    this.batches++;
    this.db.exec("BEGIN");
    try {
      for (const [i, s] of statements.entries()) {
        this.db.exec(s.sql);
        if (this.failBatch && i===1) throw Error("Synthetic transaction failure");
      }
      this.db.exec("COMMIT");
    } catch(e) { this.db.exec("ROLLBACK"); throw e; }
  }
  inventory() { return this.db.prepare("SELECT type,name,sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%'").all(); }
}
function assertCanonical(d) {
  const actual = new Map(d.inventory().map(x=>[x.name,x]));
  for (const expected of startupSchema) {
    assert.equal(actual.get(expected.name)?.type, expected.type, expected.name);
    assert.equal(normalizeDDL(actual.get(expected.name)?.sql ?? ""), normalizeDDL(expected.sql), expected.name);
  }
}
test("fresh startup installs every object and warm requests do no work", async () => {
  const d=new MemoryD1(), gate=new StartupSchemaGate();
  await gate.ensure(d,true);
  assertCanonical(d);
  assert.equal(d.batches,1);
  assert.equal(d.reads,2);
  await gate.ensure(d,true);
  assert.equal(d.batches,1);
  assert.equal(d.reads,2);
});
test("legacy base database retains real rows and installs review and graph schema", async()=>{
  const d=new MemoryD1();
  for(const f of ["schema.sql","oauth.sql"])d.db.exec(readFileSync(new URL(f,import.meta.url),"utf8"));
  d.db.prepare("INSERT INTO workspaces VALUES(?,?,?)").run("fictional-owner",1,JSON.stringify({drafts:[]}));
  const before=d.db.prepare("SELECT * FROM workspaces").all();
  await new StartupSchemaGate().ensure(d,true);
  assertCanonical(d);
  assert.deepEqual(d.db.prepare("SELECT * FROM workspaces").all(),before);
  assert.equal(d.batches,1);
});
test("fully migrated database is a no-op and readiness cannot leak across bindings", async()=>{
  const d=new MemoryD1(), gate=new StartupSchemaGate();
  for(const f of readdirSync(new URL("../migrations/",import.meta.url)).sort())d.db.exec(readFileSync(new URL("../migrations/"+f,import.meta.url),"utf8"));
  await gate.ensure(d,false);
  assertCanonical(d);
  assert.equal(d.batches,0);
  const e=new MemoryD1();
  await gate.ensure(e,true);assertCanonical(e);assert.equal(e.batches,1);
});
test("drift and reserved production calibration schema fail closed before writes", async()=>{
  const d=new MemoryD1();d.db.exec("CREATE TABLE workspaces(bad TEXT)");
  await assert.rejects(new StartupSchemaGate().ensure(d,true),/drift/);
  assert.equal(d.batches,0);
  const e=new MemoryD1();e.db.exec("CREATE TABLE review_calibration_runs(id TEXT)");
  await assert.rejects(new StartupSchemaGate().ensure(e,true),/Operator-only/);
  assert.equal(e.batches,0);
});
test("failed atomic batch leaves schema unchanged and next request can retry",async()=>{
  const d=new MemoryD1(),gate=new StartupSchemaGate(); d.failBatch=true;
  await assert.rejects(gate.ensure(d,true),/Synthetic transaction failure/);
  assert.equal(d.inventory().length,0);
  d.failBatch=false;await gate.ensure(d,true);assertCanonical(d);
});
test("concurrent cold requests safely converge without cross-request shared I/O",async()=>{
  const d=new MemoryD1(),gate=new StartupSchemaGate();
  await Promise.all(Array.from({length:8},()=>gate.ensure(d,true)));
  assertCanonical(d);assert.equal(d.inventory().length,startupSchema.length);
});
