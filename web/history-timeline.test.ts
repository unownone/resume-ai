import assert from "node:assert/strict";
import test from "node:test";
import type { ResumeDraft } from "../packages/domain/types.ts";
import { historyGroups, publicationIsCurrent, publicationPaths, publicationTarget } from "./history-timeline.ts";
import { publicRevisionGuard, publicRevisionMatches, siteRoute } from "./routes.ts";

const snapshot = (revision: number, extras: Partial<ResumeDraft> = {}): ResumeDraft => ({
  id: "fictional", name: "Fictional resume", folderId: "private", revision, children: [], design: {}, ...extras,
});

test("history includes saved head and older matching revisions without invented dates", () => {
  const current = snapshot(4);
  const groups = historyGroups(current, [snapshot(1), snapshot(3), snapshot(2), snapshot(7), snapshot(3, { id: "different" })]);
  assert.deepEqual(groups.map(group => group.label), ["Current revision", "Earlier revisions"]);
  assert.deepEqual(groups.flatMap(group => group.entries.map(entry => entry.snapshot.revision)), [4, 3, 2, 1]);
  assert.equal(groups[0].entries[0].status, "Current");
  assert.ok(groups.flatMap(group => group.entries).every(entry => entry.time === "Date unavailable"));
});

test("authoritative timestamps group by date without replacing legacy unknown dates", () => {
  const now = new Date(2026, 11, 25, 10, 30);
  const yesterday = new Date(2026, 11, 24, 8, 10);
  const groups = historyGroups(snapshot(4), [snapshot(3), snapshot(2), snapshot(1)], [
    { revision: 4, savedAt: now.getTime() },
    { revision: 3, savedAt: now.getTime() - 60000 },
    { revision: 2, savedAt: yesterday.getTime() },
  ], null, now);
  assert.deepEqual(groups.map(group => [group.label, group.entries.map(entry => entry.snapshot.revision)]),
    [["Today", [4, 3]], ["Yesterday", [2]], ["Earlier revisions", [1]]]);
  assert.equal(groups[2].entries[0].time, "Date unavailable");
});

test("active publication can be outside recent revisions; previous publication evidence does not create active link", () => {
  const current = snapshot(40, { slug: "public", publishedRevision: 3 });
  const earlier = snapshot(39, { slug: "former", publishedRevision: 1 });
  const groups = historyGroups(current, [earlier, snapshot(1)], [], snapshot(3));
  const entries = groups.flatMap(group => group.entries);
  assert.equal(entries.find(entry => entry.snapshot.revision === 3)?.status, "Published");
  assert.equal(entries.find(entry => entry.snapshot.revision === 1)?.status, "Previously published");
  const target = publicationTarget(current)!;
  const paths = publicationPaths(target);
  assert.equal(paths.href, "/r/public?revision=3&draft=fictional");
  assert.equal(paths.pdfHref, "/api/public/public/pdf?revision=3&draft=fictional");
  const link = { ...target, href: paths.href, pdfHref: paths.pdfHref };
  assert.ok(publicationIsCurrent(link, current, 3));
  assert.ok(!publicationIsCurrent(link, current, 1));
  assert.ok(!publicationIsCurrent(link, snapshot(40, { slug: "public", publishedRevision: 40 }), 3));
  assert.ok(!publicationIsCurrent(link, snapshot(40, { slug: "public", publishedRevision: 3, id: "other" }), 3));
  assert.ok(!publicationIsCurrent(link, snapshot(40, { slug: null, publishedRevision: null }), 3));
});

test("a publication badge requires reliable evidence of an actual publication", () => {
  const current = snapshot(7);
  const rows = historyGroups(current, [
    snapshot(6, { publishedRevision: 2 }), // no slug
    snapshot(5, { slug: "valid", publishedRevision: 4 }),
    snapshot(4), snapshot(2),
  ]).flatMap(group => group.entries);
  assert.equal(rows.find(entry => entry.snapshot.revision === 2)?.status, undefined);
  assert.equal(rows.find(entry => entry.snapshot.revision === 4)?.status, "Previously published");
  assert.equal(rows.find(entry => entry.snapshot.revision === 4)?.published, false);
});

test("exact public guard fails closed and ordinary public links still target live slug", () => {
  assert.deepEqual(publicRevisionGuard(new URLSearchParams()), {});
  assert.deepEqual(publicRevisionGuard(new URLSearchParams("revision=3&draft=fictional")), { revision: 3, draftId: "fictional" });
  assert.deepEqual(publicRevisionGuard(new URLSearchParams("revision=3")), { revision: 3 });
  for (const query of ["revision=0", "revision=03", "revision=1&revision=2", "revision=3&draft=a&draft=b", "revision=3&draft=", "revision=3&draft=../../private"])
    assert.equal(publicRevisionGuard(new URLSearchParams(query)), null);
  const guard = { revision: 3, draftId: "fictional" };
  assert.equal(publicRevisionMatches(guard, { id: "fictional", revision: 4 }), false);
  assert.equal(publicRevisionMatches(guard, { id: "other", revision: 3 }), false);
  assert.equal(publicRevisionMatches(guard, { id: "fictional", revision: 3 }), true);
  assert.deepEqual(siteRoute(new URL("https://example.test/r/public?revision=3&draft=fictional")), { kind: "public", slug: "public", ...guard });
  assert.deepEqual(siteRoute(new URL("https://example.test/r/public")), { kind: "public", slug: "public" });
});
