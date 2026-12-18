// Verify screen and printed pages for every preset. Only synthetic data.
import { chromium } from "playwright-core";
import { createServer } from "vite";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { presets, seed } from "../server/seed.mjs";
import { mkdirSync, writeFileSync } from "node:fs";
const out = process.env.OUTPUT;
if (out) mkdirSync(out, { recursive: true });
const server = await createServer({
  configFile: false,
  server: { host: "127.0.0.1", port: 5387, hmr: false },
  cacheDir: "node_modules/.render-cache",
  logLevel: "error",
});
await server.listen();
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
try {
  const page = await browser.newPage({
    viewport: { width: 1080, height: 1200 },
    reducedMotion: "reduce",
  });
  await page.route("**/fixture.html", (r) =>
    r.fulfill({
      contentType: "text/html",
      body: '<style>body{margin:0}#root{height:100vh}</style><div id="root"></div><script type="module" src="/scripts/benchmark.jsx"></script>',
    }),
  );
  page.on("pageerror", (e) => console.error(e));
  await page.goto(server.resolvedUrls.local[0] + "fixture.html");
  await page.waitForFunction(() => typeof window.showDraft === "function");
  const failures = [];
  for (const [i, t] of presets.entries()) {
    const d = { ...seed(true).drafts[0], design: t.design };
    try {
      const info = await page.evaluate(
        async (draft) => window.showDraft(draft),
        d,
      );
      assert.deepEqual(info.overflow, []);
      assert.equal(info.pages, info.print);
      assert.ok(info.pages > 0);
      const pdf = await page.pdf({
        preferCSSPageSize: true,
        printBackground: true,
      });
      const text = execFileSync("pdftotext", ["-raw", "-", "-"], {
        input: pdf,
        encoding: "utf8",
      });
      assert.equal(text.split("\f").length - 1, info.pages);
      const norm = (s) =>
        s
          .normalize("NFKC")
          .toLowerCase()
          .replace(/[^a-z0-9]/g, "");
      for (const n of d.children.flatMap((n) => [n, ...n.children]))
        for (const part of n.text.split("|"))
          assert.ok(norm(text).includes(norm(part)), part);
      if (out) writeFileSync(out + "/" + t.id + ".pdf", pdf);
    } catch (e) {
      failures.push([t.id, e.message.slice(0, 130)]);
    }
    if (i % 20 === 0) console.log(i + 1, t.name, failures.length);
  }
  console.log(JSON.stringify({ count: presets.length, failures }));
  assert.equal(failures.length, 0);
} finally {
  await browser.close();
  await server.close();
}
