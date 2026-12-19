import test from "node:test";
import assert from "node:assert/strict";
import { reviewAgainstJob, suggestReviewCriteria } from "./index.ts";

const jd = "Requirements\n- Experience with TypeScript\n- Kubernetes experience\nNice to have\n- Familiar with Kafka";
const fixture = { revision: 4, children: [
  { id: "experience", type: "section", text: "Experience", children: [
    { id: "bullet", type: "bullet", text: "Delivered **TypeScript** services with [notes](https://kubernetes.example/)" },
    { id: "hidden", type: "role", text: "hidden", hidden: true, children: [
      { id: "private-k", type: "bullet", text: "Kubernetes" },
    ] },
  ] },
  { id: "skills", type: "section", text: "Skills", children: [
    { id: "skills-line", type: "paragraph", text: "Kafka" },
  ] },
  { id: "contact", type: "contact", text: "Kubernetes" },
] };
test("uses only confirmed criteria and visible resume evidence without networking or mutation", (t) => {
  t.mock.method(globalThis, "fetch", () => assert.fail("Review contacted a network service"));
  const before = structuredClone(fixture);
  const result = reviewAgainstJob(fixture, jd, ["TypeScript", "Kubernetes", "Kafka"]);
  assert.equal(result.revision, 4);
  assert.deepEqual(result.findings.map(({ skill, evidenceLevel, blockId, excerpt }) => [skill, evidenceLevel, blockId, excerpt]), [
    ["TypeScript", "shown", "bullet", "Delivered TypeScript services with notes"],
    ["Kubernetes", "not-visible", undefined, undefined],
    ["Kafka", "mentioned", "skills-line", "Kafka"],
  ]);
  assert.equal(result.findings.at(-1).expectation, "good_to_have");
  assert.deepEqual(fixture, before);
});
test("does not report unconfirmed terms and caps the job description", () => {
  assert.deepEqual(reviewAgainstJob(fixture, jd, []).findings, []);
  assert.ok(suggestReviewCriteria(jd).some((item) => /kafka/iu.test(item.name)));
  assert.throws(() => reviewAgainstJob(fixture, "x".repeat(24_001), []), /24,000/);
});
