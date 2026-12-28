// A fictional, locally evaluated file must never trigger review API traffic.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { currentReviewRevisionHash } from "../web/review-binding.ts";
import { reviewResume, QUALITY_DIMENSIONS } from "../server/review-engine.ts";
import { freezeReviewLens } from "../server/review-source.ts";
import { proposeReviewCriteria } from "../web/hosted-review-api.ts";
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
const seededBullet = "Built a shared library of accessible forms and navigation patterns.";
const walk = (nodes) => nodes.flatMap((n) => [n, ...walk(n.children ?? [])]);
const node = walk(draft.children).find(
  (n) => n.type === "bullet" && n.text === seededBullet,
);
assert(node, "Expected the seeded fictional evidence bullet");
const midpoint = seededBullet.indexOf("forms") + "forms".length;
assert(midpoint > 0);
const spans=[
  {blockId:node.id,start:0,end:midpoint,quote:seededBullet.slice(0,midpoint)},
  {blockId:node.id,start:midpoint,end:seededBullet.length,quote:seededBullet.slice(midpoint)}
];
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
        quality: QUALITY_DIMENSIONS.map((d,i) => ({
          id: d.id,
          rating: 3,
          evidence: [spans[i%2]],
        })),
      };
    },
  },
);
assert.equal(result.status, "complete");
// Produce a real, synthetic engine result with a frozen JD lens. This fixture
// exercises the independent confirmation path; the adjacent lens is never
// imported as proof of what the owner reviewed.
const jobDescription = "Requirements\nDesign accessible forms.\nResponsibilities\nTest prototypes with clinical teams.";
const proposedCriteria = proposeReviewCriteria(jobDescription);
assert.equal(proposedCriteria.length, 2);
const frozenJob = await freezeReviewLens({
  confirmed: true,
  text: jobDescription,
  criteria: proposedCriteria,
});
const matchedResult = await reviewResume(
  {
    revision: {
      id: draft.id + ":" + draft.revision,
      hash: await currentReviewRevisionHash(draft),
      blocks: [{ id: node.id, section: "work", text: node.text, visible: true }],
    },
    job: frozenJob,
  },
  {
    async evaluateQuality() {
      return {
        providerId: "local-byok:jev",
        modelId: "synthetic-test",
        quality: QUALITY_DIMENSIONS.map((d, i) => ({
          id: d.id,
          rating: 3,
          evidence: [spans[i % 2]],
        })),
      };
    },
    async evaluateMatch(request) {
      return {
        providerId: "local-byok:jev",
        modelId: "synthetic-test",
        match: request.job.criteria.map((criterion, i) => ({
          id: criterion.id,
          rating: 3,
          evidence: [spans[i % spans.length]],
        })),
      };
    },
  },
);
assert.equal(matchedResult.status, "complete");
assert.ok(matchedResult.match);
assert.equal(matchedResult.jdLensHash, frozenJob.hash);
const browser = await chromium.launch({
  executablePath: process.env.CHROME,
  args: ["--no-sandbox"],
});
try {
  const built=process.env.RESUME_BUILT_UI==="1";
  if(!built){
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
  const offlineSuggestions=page.getByRole("button",{name:"Suggestions (2)"});
  await offlineSuggestions.click();
  await page.getByRole("button",{name:"View evidence",exact:true}).first().click();
  await page.getByRole("article",{name:"Selected imported evidence"}).waitFor();
  assert.equal(await page.getByRole("button",{name:"Dismiss suggestion",exact:true}).count(),0,"Offline suggestions are view-only");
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
    const tagCalls=[];
    account.on("request",r=>{const url=new URL(r.url());if(url.pathname==="/api/reviews/feedback/tags")tagCalls.push({method:r.method(),path:url.pathname});else if(url.pathname.startsWith("/api/reviews/"))writes.push(url.pathname)});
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
    const savedRegion=panel.getByRole("region",{name:"Saved local reviews"});
    const skillsTargets=savedRegion.getByRole("button",{name:"Skills and targets",exact:true});
    await skillsTargets.waitFor();
    assert.deepEqual(tagCalls,[],"Tags load only when their accordion is opened");
    await skillsTargets.click();
    const tagCard=savedRegion.locator(".review-tags");
    await tagCard.getByText("Suggested skill",{exact:true}).waitFor();
    await tagCard.getByText(spans[0].quote,{exact:true}).waitFor();
    await tagCard.getByText("Accessibility",{exact:true}).waitFor();
    assert.deepEqual(tagCalls,[{method:"POST",path:"/api/reviews/feedback/tags"}],"Opening the accordion loads tags once");
    await savedRegion.getByRole("button",{name:"Approve",exact:true}).click();
    await savedRegion.getByText("Approved skill",{exact:true}).waitFor();
    await savedRegion.getByRole("button",{name:"Undo approval",exact:true}).click();
    await savedRegion.getByRole("button",{name:"Dismiss",exact:true}).click();
    await savedRegion.getByRole("button",{name:"Restore skill",exact:true}).waitFor();
    await savedRegion.getByRole("button",{name:"Restore skill",exact:true}).click();
    await savedRegion.getByRole("button",{name:"Dismiss",exact:true}).waitFor();
    await savedRegion.getByRole("button",{name:"Edit targets",exact:true}).click();
    const targetsInput=savedRegion.getByRole("textbox",{name:"My targets"});
    await targetsInput.fill("Product design, Senior");
    await savedRegion.getByRole("button",{name:"Save targets",exact:true}).click();
    await savedRegion.getByRole("button",{name:"Edit targets",exact:true}).waitFor();
    await savedRegion.getByRole("button",{name:"Refresh saved reviews"}).click();
    await savedRegion.getByRole("button",{name:"Open local result",exact:true}).click();
    await savedRegion.getByRole("button",{name:"Skills and targets",exact:true}).click();
    await savedRegion.getByText("Product design",{exact:true}).waitFor();
    await savedRegion.getByText("Senior",{exact:true}).waitFor();
    await tagCard.scrollIntoViewIfNeeded();
    assert.equal(await panel.locator('[data-slot="inspector-body"]').evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);
    if(process.env.REVIEW_SCREENSHOT_DIR)await account.screenshot({path:join(process.env.REVIEW_SCREENSHOT_DIR,`owner-skills-targets-${width}.png`),animations:"disabled"});
    assert.equal(tagCalls.length,7,"List, approve, undo, dismiss, restore, target save, and reopen each load current state");
    assert.ok(tagCalls.every(call=>call.method==="POST"&&call.path==="/api/reviews/feedback/tags"));
    const suggestions=savedRegion.getByRole("button",{name:"Suggestions (2)"});
    await suggestions.click();
    const viewEvidence=savedRegion.getByRole("button",{name:"View evidence",exact:true});
    assert.equal(await viewEvidence.count(),2);
    await viewEvidence.first().click();
    await savedRegion.getByRole("article",{name:"Selected imported evidence"}).waitFor();
    const dismiss=savedRegion.getByRole("button",{name:"Dismiss suggestion",exact:true});
    await dismiss.first().waitFor();
    assert.equal(await dismiss.count(),2);
    await dismiss.first().click();
    await savedRegion.getByRole("button",{name:"Restore suggestion",exact:true}).first().waitFor();
    assert.equal(await savedRegion.getByRole("button",{name:"Ignore evidence",exact:true}).count(),1,"Suggestion dismissal must not dismiss its evidence");
    await savedRegion.getByRole("button",{name:"Refresh saved reviews"}).click();
    await savedRegion.getByRole("button",{name:"Open local result",exact:true}).click();
    await savedRegion.getByRole("button",{name:"Suggestions (2)"}).click();
    await savedRegion.getByRole("button",{name:"Restore suggestion",exact:true}).waitFor();
    assert.equal(await savedRegion.getByRole("button",{name:"Restore suggestion",exact:true}).count(),1,"Suggestion dismissal persists independently");
    assert.equal(await savedRegion.getByRole("button",{name:"Dismiss suggestion",exact:true}).count(),1);
    await savedRegion.getByRole("button",{name:"Restore suggestion",exact:true}).click();
    await dismiss.nth(1).waitFor();
    await savedRegion.getByRole("button",{name:"Imported evidence (2)"}).click();
    const first=savedRegion.getByRole("button",{name:/^1\./}),second=savedRegion.getByRole("button",{name:/^2\./});
    await first.click();
    await savedRegion.getByRole("button",{name:"Ignore evidence",exact:true}).click();
    await savedRegion.getByRole("button",{name:"Restore evidence",exact:true}).waitFor();
    assert.equal(await first.getByText("Ignored",{exact:true}).count(),1);
    assert.equal(await second.getByText("Ignored",{exact:true}).count(),0,"Other range in same block not dismissed");
    await second.click();
    assert.equal(await savedRegion.getByRole("button",{name:"Ignore evidence",exact:true}).count(),1);
    // Reopen the saved immutable result, proving the action persisted on demand.
    await savedRegion.getByRole("button",{name:"Refresh saved reviews"}).click();
    await savedRegion.getByRole("button",{name:"Open local result",exact:true}).click();
    await savedRegion.getByRole("button",{name:"Imported evidence (2)"}).click();
    await first.getByText("Ignored",{exact:true}).waitFor();
    assert.equal(await second.getByText("Ignored",{exact:true}).count(),0);
    await first.click();await savedRegion.getByRole("button",{name:"Restore evidence",exact:true}).click();
    await savedRegion.getByRole("button",{name:"Ignore evidence",exact:true}).waitFor();
    assert.equal(await first.getByText("Ignored",{exact:true}).count(),0);
    await panel.getByRole("button",{name:"Delete local result",exact:true}).click();
    await panel.getByRole("group",{name:"Confirm local review deletion"}).getByRole("button",{name:"Delete saved result"}).click();
    await panel.getByText("No saved local reviews for this resume.",{exact:true}).waitFor();
    assert.equal(await panel.getByRole("button",{name:"Save to account",exact:true}).isEnabled(),true);
    await savedRegion.getByRole("button",{name:"My targets",exact:true}).click();
    await savedRegion.getByText("Product design",{exact:true}).waitFor();
    await savedRegion.getByText("Senior",{exact:true}).waitFor();
    assert.equal(await savedRegion.getByText("Approved skill",{exact:true}).count(),0);
    assert.equal(tagCalls.length,8);
    assert.deepEqual(writes,["/api/reviews/local/availability","/api/reviews/local/import","/api/reviews/local/list","/api/reviews/local/get","/api/reviews/feedback/list","/api/reviews/local/list","/api/reviews/local/get","/api/reviews/feedback/list","/api/reviews/feedback/action","/api/reviews/local/list","/api/reviews/local/get","/api/reviews/feedback/list","/api/reviews/feedback/action","/api/reviews/feedback/action","/api/reviews/local/list","/api/reviews/local/get","/api/reviews/feedback/list","/api/reviews/feedback/action","/api/reviews/local/delete"]);
    await account.close();
    console.log("Explicit local account save/read/exact evidence ignore/restore/delete passed at "+width+"px with no hosted review calls");
  }
  }
  // Independent matched-lens confirmation must precede an account write. The
  // result is genuine reviewResume output, while the user separately supplies
  // the exact job text and confirms the selected criteria in the UI.
  for (const width of [1440, 390, 320]) {
    const matched = await browser.newPage({
      viewport: { width, height: width===320?700:width===390?844:940 },
      reducedMotion: "reduce",
    });
    const requests = [];
    matched.on("request", request => {
      const url = new URL(request.url());
      if (url.pathname.startsWith("/api/reviews/")) requests.push(url.pathname);
    });
    // A production bundle has no development login. Restore the fictional
    // workspace through its ordinary guest handoff and exercise offline UI.
    if(built)await matched.addInitScript(draft=>sessionStorage.setItem("resume-guest-account-handoff:v1", JSON.stringify({at:Date.now(),draft})), draft);
    await matched.goto(new URL("/resumes/" + draft.id, base).href);
    await matched.getByRole("button", { name: "Review", exact: true }).click();
    await matched.getByRole("button", { name: "Import local result" }).click();
    const file = matched.getByLabel("Choose local review JSON");
    await matched.locator("#local-review-file:enabled").waitFor();
    await file.setInputFiles({
      name: "synthetic-matched-review.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify({result:matchedResult,jobLens:{confirmed:true,text:jobDescription,criteria:proposedCriteria}})),
    });
    await matched.getByText("Unbound", { exact: true }).waitFor();
    const save = matched.getByRole("button", { name: "Save privately", exact: true });
    assert.equal(await save.count(), 0);
    assert.deepEqual(requests, [], "Importing and viewing an unbound result sends no review request");
    if (process.env.REVIEW_SCREENSHOT_DIR) {
      mkdirSync(process.env.REVIEW_SCREENSHOT_DIR, { recursive: true });
      await matched.screenshot({ path: join(process.env.REVIEW_SCREENSHOT_DIR, `matched-byok-unbound-${width}.png`), animations: "disabled" });
    }

    await matched.getByRole("button", { name: "Confirm job description", exact: true }).click();
    const jd = matched.getByLabel("Original job description");
    assert.equal(await jd.inputValue(),"","Bundled text must not prefill confirmation");
    await jd.fill("Requirements\nDesign accessible forms.\nResponsibilities\nTest prototypes with hospital teams.");
    const criteria = matched.getByRole("checkbox", { name: "These are the criteria I reviewed." });
    await criteria.check();
    if (process.env.REVIEW_SCREENSHOT_DIR) {
      await matched.screenshot({ path: join(process.env.REVIEW_SCREENSHOT_DIR, `matched-byok-confirm-${width}.png`), animations: "disabled" });
    }
    await matched.getByRole("button", { name: "Match to review", exact: true }).click();
    await matched.getByText("Job description or criteria do not match this review.", { exact: true }).waitFor();
    assert.equal(await save.count(), 0, "A different JD cannot bind the result");
    assert.deepEqual(requests, [], "A mismatched JD does not call account or hosted review APIs");

    // Change requests clear the candidate match. Re-enter exact text and
    // independently tick the parser's criteria before matching again.
    await jd.fill(jobDescription);
    await criteria.check();
    await matched.getByRole("button", { name: "Match to review", exact: true }).click();
    await matched.getByRole("heading", { name: "Job description matched" }).waitFor();
    await matched.getByRole("button", { name: "Change job description", exact: true }).click();
    await jd.fill(jobDescription + "\nPreferred: patient care.");
    assert.equal(await matched.getByRole("heading", { name: "Job description matched" }).count(), 0, "Editing after a successful match clears it");
    assert.equal(await save.count(), 0, "A changed JD cannot be saved against the old lens");
    assert.deepEqual(requests, []);

    await jd.fill(jobDescription);
    await criteria.check();
    if (process.env.REVIEW_SCREENSHOT_DIR) {
      await matched.screenshot({ path: join(process.env.REVIEW_SCREENSHOT_DIR, `matched-byok-confirm-${width}.png`), animations: "disabled" });
    }
    await matched.getByRole("button", { name: "Match to review", exact: true }).click();
    await matched.getByText("Job description matched", { exact: true }).waitFor();
    assert.equal(await save.count(), 0, "Account availability remains an explicit check");
    assert.deepEqual(requests, [], "Confirmation, parser selection and match remain local");
    if (process.env.REVIEW_SCREENSHOT_DIR) {
      await matched.screenshot({ path: join(process.env.REVIEW_SCREENSHOT_DIR, `matched-byok-matched-${width}.png`), animations: "disabled" });
    }
    if(built){
      assert.equal(await matched.getByRole("button",{name:"Check account saving"}).count(),0);
      assert.deepEqual(requests,[]);
    }else{
    await matched.getByRole("button", { name: "Check account saving", exact: true }).click();
    await matched.getByRole("button", { name: "Save privately", exact: true }).waitFor();
    assert.equal(await save.isEnabled(), true, "Explicit availability check unlocks the private save");
    assert.deepEqual(requests, ["/api/reviews/local/availability"]);
    await matched.getByRole("button", { name: "Save privately", exact: true }).click();
    await matched.getByText("Saved privately", { exact: true }).waitFor();
    assert.deepEqual(requests, ["/api/reviews/local/availability", "/api/reviews/local/import"]);
    }
    await matched.getByRole("button", { name: "Review scores and evidence" }).click();
    await matched.getByRole("button",{name:"Skills and targets",exact:true}).click();
    const guestTags=matched.locator(".review-tags");
    await guestTags.getByText("Accessibility",{exact:true}).waitFor();
    await guestTags.getByText("Suggested skill",{exact:true}).waitFor();
    await guestTags.getByText(spans[0].quote,{exact:true}).waitFor();
    if(process.env.REVIEW_SCREENSHOT_DIR)await matched.screenshot({path:join(process.env.REVIEW_SCREENSHOT_DIR,`guest-skills-targets-${width}.png`),animations:"disabled"});
    assert.equal(await matched.getByRole("button",{name:"Edit targets",exact:true}).count(),0,"Guest view has no private target editor");
    assert.equal(await matched.getByText("My targets",{exact:true}).count(),0,"Guest view does not expose saved owner targets");
    assert.equal(await matched.getByRole("button",{name:"Approve",exact:true}).count(),0,"Guest view has no tag write controls");
    assert.equal(await matched.getByRole("button",{name:"Dismiss",exact:true}).count(),0,"Guest view has no tag write controls");
    await matched.getByRole("button",{name:"Suggestions (2)"}).click();
    assert.equal(await matched.getByRole("button",{name:"View evidence",exact:true}).count(),2);
    const views=matched.getByRole("button",{name:"View evidence",exact:true});
    await views.last().scrollIntoViewIfNeeded();
    if(process.env.REVIEW_SCREENSHOT_DIR)await matched.screenshot({path:join(process.env.REVIEW_SCREENSHOT_DIR,`suggestions-${width}.png`),animations:"disabled"});
    await views.last().click();
    await matched.getByRole("article",{name:"Selected imported evidence"}).getByText(spans[1].quote,{exact:true}).waitFor();
    await matched.getByRole("article",{name:"Selected imported evidence"}).waitFor();
    assert.equal(await matched.getByRole("button",{name:"Dismiss suggestion",exact:true}).count(),0,"Bound guest preview remains view-only");
    await matched.getByRole("button", { name: "Go to block" }).waitFor();
    const body = matched.locator('[data-slot="inspector-body"]');
    assert.equal(await body.evaluate(el => el.scrollWidth <= el.clientWidth + 1), true);
    assert.equal(await matched.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, "The matched flow must not clip horizontally");
    if(built)assert.deepEqual(requests,[]);
    await matched.close();
    console.log(`Independent JD match, edit invalidation and ${built?"offline guest isolation":"explicit private save"} passed at ${width}px`);
  }
} finally {
  await browser.close();
}
