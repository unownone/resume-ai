import test from "node:test";
import assert from "node:assert/strict";
import { siteRoute, workspacePath } from "../web/routes.ts";
import { renderSitePage, sitePage } from "./pages.ts";
const template = "<title>Resume AI</title><!-- route:start -->old<!-- route:end -->";
const route = (value) => siteRoute(new URL(value, "https://example.test"));

test("page paths are explicit, public links outrank legacy private query parameters", () => {
  assert.deepEqual(route("/"), { kind: "workspace", page: "Resumes" });
  assert.deepEqual(route("/resumes/new"), { kind: "workspace", page: "Resumes", create: true });
  assert.deepEqual(route(workspacePath("Editor", "resume-1")), { kind: "workspace", page: "Editor", draft: "resume-1" });
  assert.deepEqual(route("/resumes/resume-1/revisions/7"), route("/?draft=resume-1&revision=7"));
  assert.deepEqual(route("/r/my-resume?draft=private&revision=7"), { kind: "public", slug: "my-resume" });
  assert.equal(route("/not-a-page").kind, "missing");
  assert.equal(route("/connect").page, "Agent access");
});
test("initial page HTML contains dashboard, published body, and honest HTTP status", async () => {
  assert.match(renderSitePage(template, route("/")).html, /<h1>Your resumes<\/h1>/);
  assert.match(renderSitePage(template, route("/")).html, /href="\/resumes\/new"/);
  const pub = renderSitePage(template, route("/r/fictional"), { children: [
    { type: "header", text: "$& Public <Resume>" },
    { type: "section", text: "Experience", children: [{ type: "bullet", text: "Built the example" }] },
    { type: "section", text: "Not visible", hidden: true },
  ] });
  assert.equal(pub.status, 200);
  assert.match(pub.html, /\$&amp; Public &lt;Resume&gt;/);
  assert.match(pub.html, /Built the example/);
  assert.doesNotMatch(pub.html, /Not visible/);
  assert.equal(renderSitePage(template, route("/r/missing")).status, 404);
  assert.equal(renderSitePage(template, route("/unknown")).status, 404);
  const privateRoute = "https://example.test/resumes/private/revisions/2";
  const response = await sitePage(new Request(privateRoute), async () => template, async () => {
    assert.fail("Private pages must not fetch document data during rendering.");
  });
  assert.match(await response.text(), /Sign in/);
  assert.equal(response.headers.get("cache-control"), "no-store");
});
