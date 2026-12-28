import assert from "node:assert/strict";
import test from "node:test";
import outcomes from "./review-engine/research-outcomes.json" with { type: "json" };

// IKR-78 Local Benchmark Experiment Summary, held-out table only.
// Reproduce reported arithmetic. No inference or independent ground truth.
test("IKR-78 author-labelled simulations reproduce the reported held-out errors", () => {
  assert.equal(outcomes.length, 12);
  const scored = outcomes.filter(r => !r.reference.includes(null));
  assert.equal(scored.length, 10);
  for (const [method, expected] of [
    ["legacy", [21.7, 27.7]], ["deterministic", [12.1, 15.2]], ["simulation", [9.3, 10.8]],
  ]) {
    const mae = [0, 1].map(i => scored.reduce((sum, r) =>
      sum + Math.abs(r[method][i] - r.reference[i]), 0) / scored.length);
    assert.deepEqual(mae, expected);
  }
  assert.equal(outcomes.filter(r => r.critical[0] === r.critical[1]).length, 10);
  for (const row of outcomes.filter(r => r.reference.includes(null)))
    assert.ok(row.simulation.includes(null));
});
