// Exercise mobile public reading without a live publication or an account.
import assert from "node:assert/strict";
import { chromium, webkit } from "playwright-core";

const base = new URL(process.env.BASE_URL || "http://127.0.0.1:5253");
assert(["127.0.0.1", "localhost", "[::1]"].includes(base.hostname));
const block = (id, type, text, children) => ({ id, type, text, ...(children && { children }) });
const draft = {
  id: "public-fixture",
  revision: 7,
  design: { paper: "A4", margin: 16, size: 10, layout: "double" },
  children: [
    block("name", "header", "Parker Example", [
      block("contact", "contact", "[Portfolio](https://example.test/portfolio)"),
    ]),
    block("experience", "section", "Work Experience", [
      block("job", "role", "Designer | 2023–Present"),
      block("bullet", "bullet", "Built **accessible forms**."),
    ]),
    block("education", "section", "Education", [
      block("study", "paragraph", "Fictional College"),
    ]),
  ],
};
const browser = process.env.WEBKIT_EXECUTABLE
  ? await webkit.launch({ executablePath: process.env.WEBKIT_EXECUTABLE })
  : await chromium.launch({
      executablePath: process.env.CHROME || "/usr/bin/chromium",
      args: ["--no-sandbox"],
    });
try {
  const page = await browser.newPage({
    viewport: { width: 320, height: 700 },
    isMobile: true,
    hasTouch: true,
  });
  page.setDefaultTimeout(8000);
  const unexpected = [];
  page.on("request", (request) => {
    if (/\/(api\/workspace|api\/resume_preview|oauth\/|firebase\/auth)/u.test(request.url()))
      unexpected.push(request.url());
  });
  await page.context().addCookies([{ name: "preview_access_fixture", value: "access-test", url: base.origin }]);
  let release;
  const paused = new Promise((resolve) => { release = resolve; });
  await page.route(url => url.pathname === "/api/public/example", async (route) => {
    await paused;
    assert.match((await route.request().allHeaders()).cookie ?? "", /preview_access_fixture=access-test/u);
    const requested = new URL(route.request().url());
    if (requested.search) {
      assert.equal(requested.searchParams.get("revision"), "7");
      assert(["public-fixture", "private"].includes(requested.searchParams.get("draft")));
    }
    await route.fulfill({ json: draft });
  });
  try {
    // Exact public publication pins must match both ID and revision.
    await page.goto(new URL("/r/example?draft=public-fixture&revision=7", base).href);
    await page.getByRole("status").filter({ hasText: "Loading resume" }).waitFor();
    assert.equal(await page.locator("main").getAttribute("aria-busy"), "true");
    assert.equal(await page.locator(".gate, .shell, .reader").count(), 0);
  } finally {
    release();
  }

  const article = page.getByRole("article", { name: "Published resume" });
  await article.getByRole("heading", { level: 1 }).waitFor();
  assert.equal(await article.getByRole("heading", { level: 1 }).textContent(), "Parker Example");
  assert.equal(await article.getByRole("link", { name: "Portfolio" }).getAttribute("href"),
    "https://example.test/portfolio");
  const bold = article.locator("strong").filter({ hasText: "accessible forms" });
  await bold.waitFor();
  assert.ok(await bold.evaluate((el) => parseFloat(getComputedStyle(el).fontSize) >= 14));
  assert.deepEqual(await page.getByRole("button").allTextContents(), ["Page layout", "Export PDF"]);
  await page.getByRole("button", { name: "Page layout" }).click();
  await article.getByRole("group", { name: /Page 1 of/ }).waitFor();
  await page.getByRole("button", { name: "Reading view" }).click();
  await article.getByRole("heading", { level: 1, name: "Parker Example" }).waitFor();
  await page.getByRole("button", { name: "Export PDF" }).click();
  const finalLink = page.getByRole("link", { name: "View final PDF" });
  const downloadLink = page.getByRole("link", { name: "Download PDF" });
  await finalLink.waitFor();
  assert.match(await downloadLink.getAttribute("href"), /^blob:/u);
  assert.equal(await finalLink.getAttribute("href"), await downloadLink.getAttribute("href"));
  assert.equal(await finalLink.getAttribute("target"), "_blank");
  assert.equal(await page.getByText(/private preview|revision|workspace/i).count(), 0);
  const productLink = page.getByRole("link", { name: "resumes.ikr.one", exact: true });
  assert.equal(await productLink.getAttribute("href"), "https://resumes.ikr.one/");
  const siteLink = page.getByRole("link", { name: "ikr.one", exact: true });
  assert.equal(await siteLink.getAttribute("href"), "https://ikr.one/");
  assert.equal(await siteLink.getAttribute("rel"), "noopener noreferrer");
  const githubLink = page.getByRole("link", { name: "GitHub", exact: true });
  assert.equal(await githubLink.getAttribute("href"), "https://github.com/unownone");
  assert.equal(await page.getByRole("link", { name: "jobOS", exact: true }).getAttribute("href"), "https://jobs.ikr.one/");
  assert.equal(await page.getByRole("link", { name: "Prosume", exact: true }).getAttribute("href"), "https://resume.ikr.one/");
  assert.equal(await page.getByRole("link", { name: "Hire a Cat", exact: true }).getAttribute("href"), "https://hire-a-cat.com/");
  assert.match(await page.getByText("Made with love by", { exact: false }).textContent(), /ikr\.one/u);
  assert.ok(await productLink.evaluate((el) => el.closest("footer").previousElementSibling.tagName === "ARTICLE"));
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
  assert.equal(await page.title(), "Resume · Resume AI");

  await page.goto(new URL("/r/example", base).href);
  await page.getByRole("article", { name: "Published resume" }).getByRole("heading", { level: 1, name: "Parker Example" }).waitFor();

  // A correct revision with a different pinned draft ID cannot expose private or
  // unrelated content even when the API responds with the fictional publication.
  await page.goto(new URL("/r/example?draft=private&revision=7", base).href);
  await page.getByRole("heading", { name: "Resume not found" }).waitFor();
  assert.equal(await page.getByRole("article", { name: "Published resume" }).count(), 0);
  assert.equal(await page.getByRole("link", { name: "Download PDF" }).count(), 0);
  assert.deepEqual(unexpected, []);

  await page.route("**/api/public/missing", (route) =>
    route.fulfill({ status: 404, json: { error: "Fixture went away" } }),
  );
  await page.goto(new URL("/r/missing", base).href);
  await page.getByRole("heading", { name: "Resume not found" }).waitFor();
  assert.equal(await page.getByRole("button").count(), 0);

  let requests = 0;
  await page.route("**/api/public/retry", (route) =>
    ++requests === 1
      ? route.fulfill({ status: 503, json: { error: "Synthetic outage" } })
      : route.fulfill({ json: draft }),
  );
  await page.goto(new URL("/r/retry", base).href);
  await page.getByRole("heading", { name: "Couldn’t load this resume" }).waitFor();
  await page.getByRole("button", { name: "Try again" }).click();
  await page.getByRole("heading", { level: 1, name: "Parker Example" }).waitFor();
  assert.equal(requests, 2);
  assert.deepEqual(unexpected, []);

  const desktop = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await desktop.route("**/api/public/long-example", (route) => route.fulfill({
    json: { ...draft, children: [...draft.children, block("projects", "section", "Projects",
      Array.from({ length: 55 }, (_, index) => block(
        "project-" + index, "paragraph",
        "Fictional project " + index + ": improved reliability through routine measurements and tests.",
      ))) ] },
  }));
  await desktop.goto(new URL("/r/long-example", base).href);
  const desktopArticle = desktop.getByRole("article", { name: "Published resume" });
  await desktopArticle.getByRole("group", { name: /Page 2 of/ }).waitFor();
  await desktopArticle.getByRole("group", { name: /Page / }).getByText(/Fictional project 54:/).waitFor();
  assert.equal(await desktopArticle.getByRole("heading", { level: 1 }).count(), 1);
  assert.equal(await desktopArticle.locator(".public-flow").isVisible(), false);
  console.log("Public mobile reader: resume-first, readable text, working links, loading, not found, and retry.");
} finally {
  await browser.close();
}
