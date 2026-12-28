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
  console.log("Offline BYOK preview, stale digest rejection, evidence and clear passed without review requests.");
  await page.unroute("**/api/reviews/**");
  const unavailableCalls=[];
  await page.route("**/api/reviews/**",route=>{
    unavailableCalls.push(new URL(route.request().url()).pathname);
    assert.equal(unavailableCalls.at(-1),"/api/reviews/local/availability");
    return route.fulfill({json:{available:false}});
  });
  await upload(result);
  await page.getByText("Local BYOK · untrusted import",{exact:true}).waitFor();
  await page.getByRole("button",{name:"Check account saving"}).click();
  await page.getByText("Account saving is unavailable. Local preview still works.",{exact:true}).waitFor();
  assert.equal(await page.getByRole("button",{name:"Save to account",exact:true}).count(),0);
  assert.equal(await page.getByRole("button",{name:"Saved local reviews",exact:true}).count(),0);
  assert.deepEqual(unavailableCalls,["/api/reviews/local/availability"]);
  await page.close();
  for(const width of [1280,390,320]){
    const account=await browser.newPage({viewport:{width,height:900},reducedMotion:"reduce"});
    const writes=[];
    account.on("request",r=>{if(new URL(r.url()).pathname.startsWith("/api/reviews/"))writes.push(new URL(r.url()).pathname)});
    await account.goto(new URL("/resumes/"+draft.id,base).href);
    await account.getByRole("button",{name:"Review",exact:true}).click();
    await account.getByRole("button",{name:"Import local result"}).click();
    const file=account.getByLabel("Choose local review JSON");
    await account.locator("#local-review-file:enabled").waitFor();
    await file.setInputFiles({name:"synthetic.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(result))});
    await account.getByText("Local BYOK · untrusted import",{exact:true}).waitFor();
    assert.deepEqual(writes,[],"Preview must not send anything");
    const panel=account.getByRole(width<768?"dialog":"complementary",{name:"Resume review"});
    assert.equal(await panel.locator('[data-slot="inspector-body"]').evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);
    assert.equal(await panel.getByRole("button",{name:"Save to account",exact:true}).count(),0);
    assert.equal(await panel.getByRole("button",{name:"Saved local reviews",exact:true}).count(),0);
    await panel.getByRole("button",{name:"Check account saving",exact:true}).click();
    await panel.getByRole("button",{name:"Save to account",exact:true}).click();
    await panel.getByText("Saved to account",{exact:true}).waitFor();
    assert.deepEqual(writes,["/api/reviews/local/availability","/api/reviews/local/import"]);
    await panel.getByRole("button",{name:"Saved local reviews",exact:true}).click();
    await panel.getByText("Local BYOK · self-reported",{exact:true}).waitFor();
    await panel.getByRole("button",{name:"Open local result",exact:true}).click();
    await panel.getByRole("region",{name:"Saved local reviews"}).getByRole("button",{name:"Imported evidence (1)"}).waitFor();
    await panel.getByRole("button",{name:"Delete local result",exact:true}).click();
    await panel.getByRole("group",{name:"Confirm local review deletion"}).getByRole("button",{name:"Delete saved result"}).click();
    await panel.getByText("No saved local reviews for this resume.",{exact:true}).waitFor();
    assert.equal(await panel.getByRole("button",{name:"Save to account",exact:true}).isEnabled(),true);
    assert.deepEqual(writes,["/api/reviews/local/availability","/api/reviews/local/import","/api/reviews/local/list","/api/reviews/local/get","/api/reviews/local/delete"]);
    await account.close();
    console.log("Explicit local account save/read/delete passed at "+width+"px with no hosted review calls");
  }
} finally {
  await browser.close();
}
