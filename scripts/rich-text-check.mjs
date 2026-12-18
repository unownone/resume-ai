// Verify visible preview and browser-generated PDF with a synthetic local draft.
// Start a local Vite dev server, then BASE_URL=http://127.0.0.1:5173 node scripts/rich-text-check.mjs
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chromium } from "playwright-core";

const origin = new URL(process.env.BASE_URL || "http://127.0.0.1:5173");
assert(
  ["127.0.0.1", "localhost", "[::1]"].includes(origin.hostname),
  "Use a loopback demo",
);
const leaf = (id, type, text, extra = {}) => ({ id, type, text, ...extra });
const draft = {
  id: "rich-fixture",
  revision: 1,
  children: [
    leaf("name", "header", "Riley Sample", {
      children: [
        leaf(
          "contact",
          "contact",
          "[Portfolio](https://example.test/resume) · [Email](mailto:resume@example.test) · [Call](tel:+15550101010)",
        ),
      ],
    }),
    leaf("experience", "section", "Work Experience", {
      kind: "experience",
      children: [
        leaf(
          "employer",
          "experience",
          "[Synthetic Labs](https://example.test/employer)",
          {
            children: [
              leaf("role", "role", "Software Engineer | 2023–Present", {
                children: [
                  leaf("list", "list", "", {
                    listStyle: {
                      marker: "decimal",
                      color: "#006b58",
                      indent: 2,
                      gap: 3,
                    },
                    children: [
                      leaf("launch", "bullet", "Launched the system", {
                        typography: { weight: 580, size: 12, lineHeight: 1.5 },
                        richText: [
                          { text: "Launched", bold: true },
                          { text: " the " },
                          {
                            text: "system",
                            italic: true,
                            underline: true,
                            strike: true,
                          },
                        ],
                      }),
                      leaf(
                        "fallback",
                        "bullet",
                        "**Legacy bold** followed by [an unsafe URI](javascript:alert(1)).",
                      ),
                    ],
                  }),
                ],
              }),
            ],
          },
        ),
      ],
    }),
    leaf(
      "long",
      "paragraph",
      Array.from(
        { length: 110 },
        (_, i) =>
          "Line " +
          (i + 1) +
          " with [**linked text**](https://example.test/continuation)",
      ).join("\n"),
    ),
  ],
};
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
try {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 900 },
    reducedMotion: "reduce",
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/api/resume_preview", (route) =>
    route.fulfill({ json: { draft } }),
  );
  await page.goto(new URL("/?draft=rich-fixture&revision=1", origin).href);
  const preview = page.locator(".preview-frame");
  const sheet = preview.first();
  await sheet.locator('[data-block-id="launch"] strong').waitFor();
  assert.equal(
    await sheet.locator('[data-block-id="launch"] strong').textContent(),
    "Launched",
  );
  assert.equal(
    await sheet.locator('[data-block-id="launch"] em u s').textContent(),
    "system",
  );
  assert.equal(
    await sheet.locator('[data-block-id="launch"]').getAttribute("data-marker"),
    "1.",
  );
  assert.equal(
    await sheet
      .locator('[data-block-id="fallback"]')
      .getAttribute("data-marker"),
    "2.",
  );
  assert.equal(
    await sheet
      .locator('[data-block-id="launch"]')
      .evaluate((el) => getComputedStyle(el).fontSize),
    "16px",
  );
  assert.equal(
    await sheet.getByRole("link", { name: "Portfolio" }).getAttribute("href"),
    "https://example.test/resume",
  );
  assert.equal(
    await sheet.getByRole("link", { name: "Email" }).getAttribute("href"),
    "mailto:resume@example.test",
  );
  assert.equal(
    await sheet.getByRole("link", { name: "Call" }).getAttribute("href"),
    "tel:+15550101010",
  );
  assert.equal(await preview.locator('a[href^="javascript:"]').count(), 0);
  assert.ok((await preview.count()) > 1);
  assert.ok(
    (await preview.locator('[data-block-id="long"] a strong').count()) >= 110,
  );
  assert.ok(
    (await page
      .locator('.paper-output [data-block-id="long"] a strong')
      .count()) >= 110,
  );
  await page.evaluate(() => document.fonts.ready);
  const pdf = await page.pdf({
    preferCSSPageSize: true,
    printBackground: true,
  });
  const links = execFileSync("pdfinfo", ["-url", "-"], {
    input: pdf,
    encoding: "utf8",
  });
  assert.match(links, /https:\/\/example.test\/resume/u);
  assert.match(links, /https:\/\/example.test\/employer/u);
  assert.match(links, /https:\/\/example.test\/continuation/u);
  assert.doesNotMatch(links, /javascript:/iu);
  const text = execFileSync("pdftotext", ["-", "-"], {
    input: pdf,
    encoding: "utf8",
  });
  assert.match(text, /Launched the system/u);
  assert.match(text, /Line 110/u);
  assert.doesNotMatch(text, /\*\*Legacy bold\*\*/u);
  assert.deepEqual(errors, []);
  console.log(
    "Verified inline styles, list markers, safe links, long-block pagination and PDF link annotations",
  );
} finally {
  await browser.close();
}
