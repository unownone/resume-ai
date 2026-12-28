// A fictional, locally evaluated file must never trigger review API traffic.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { currentReviewRevisionHash } from "../web/review-binding.ts";
import { reviewResume, QUALITY_DIMENSIONS } from "../server/review-engine.ts";
const base = new URL(process.env.BASE_URL);
assert(["127.0.0.1", "localhost", "[::1]"].includes(base.hostname));
const workspace = await fetch(new URL("/api/workspace", base), {
  method: "POST",
  headers: {
    Origin: base.origin,
    Authorization: "Bearer dev",
    "Content-Type": "application/json",
  },
  body: "{}",
});
assert(workspace.ok);
const {
  drafts: [draft],
} = await workspace.json();
const walk = (nodes) => nodes.flatMap((n) => [n, ...walk(n.children ?? [])]);
const node = walk(draft.children).find(
  (n) => n.type === "bullet" && n.text.trim(),
);
const span = {
  blockId: node.id,
  start: 0,
  end: node.text.length,
  quote: node.text,
};
const result = await reviewResume(
  {
    revision: {
      id: draft.id + ":" + draft.revision,
      hash: await currentReviewRevisionHash(draft),
      blocks: [
        { id: node.id, section: "work", text: node.text, visible: true },
      ],
    },
  },
  {
    async evaluateQuality() {
      return {
        providerId: "local-byok:jev",
        modelId: "synthetic-test",
        quality: QUALITY_DIMENSIONS.map((d) => ({
          id: d.id,
          rating: 3,
          evidence: [span],
        })),
      };
    },
  },
);
assert.equal(result.status, "complete");
const browser = await chromium.launch({
  executablePath: process.env.CHROME,
  args: ["--no-sandbox"],
});
try {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 900 },
    reducedMotion: "reduce",
  });
  const calls = [];
  await page.route("**/api/reviews/**", (route) => {
    calls.push(route.request().method());
    return route.abort();
  });
  await page.goto(new URL("/resumes/" + draft.id, base).href);
  await page.getByRole("button", { name: "Review", exact: true }).click();
  await page.getByRole("button", { name: "Import local result" }).click();
  const file = page.getByLabel("Choose local review JSON");
  const upload = (value) =>
    file.setInputFiles({
      name: "fictional.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(value)),
    });
  await page.locator("#local-review-file:enabled").waitFor();
  await upload({ ...result, resumeRevisionHash: "b".repeat(64) });
  await page.getByText(/not a valid local review/).waitFor();
  const jump = page.getByRole("button", { name: "Go to block" });
  assert.equal(await jump.count(), 0);
  await upload(result);
  await page.getByText("Local BYOK · untrusted import").waitFor();
  await jump.waitFor();
  if (process.env.REVIEW_SCREENSHOT_DIR) {
    mkdirSync(process.env.REVIEW_SCREENSHOT_DIR, { recursive: true });
    await page.screenshot({
      path: join(
        process.env.REVIEW_SCREENSHOT_DIR,
        "fictional-offline-import.png",
      ),
      animations: "disabled",
    });
  }
  await page.getByRole("button", { name: "Clear preview" }).click();
  assert.equal(await jump.count(), 0);
  assert.deepEqual(calls, []);
  console.log(
    "Offline BYOK preview, stale digest rejection, evidence and clear passed without review requests.",
  );
} finally {
  await browser.close();
}
