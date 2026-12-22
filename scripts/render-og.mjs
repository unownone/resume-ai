import { chromium } from "playwright-core";
import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const html = new URL("./og-card.html", import.meta.url);
const capture = new URL("./og-card-2x.png", import.meta.url);
const chrome = process.env.CHROME || "/usr/bin/google-chrome";

const browser = await chromium.launch({ executablePath: chrome, args: ["--no-sandbox"] });
try {
  const page = await browser.newPage({
    viewport: { width: 1200, height: 630 },
    deviceScaleFactor: 2,
  });
  await page.goto(html.href, { waitUntil: "networkidle" });
  await page.evaluate(() => document.fonts.ready);
  const shot = await page.screenshot({ type: "png", clip: { x: 0, y: 0, width: 1200, height: 630 } });
  await writeFile(fileURLToPath(capture), shot);
} finally {
  await browser.close();
}

console.log("Wrote", fileURLToPath(capture));
