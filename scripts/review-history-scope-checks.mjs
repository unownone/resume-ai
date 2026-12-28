import assert from "node:assert/strict";
import { chromium } from "playwright-core";
const origin = new URL(process.env.BASE_URL);
assert(["127.0.0.1", "localhost", "[::1]"].includes(origin.hostname));
const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ["--no-sandbox"] });
try {
  for (const scope of ["owner", "draft", "revision", "transport"]) {
    const page = await browser.newPage();
    await page.goto(new URL("/review-history-example.html", origin).href);
    await page.getByText("Quality 72", { exact:true }).waitFor();
    await page.getByRole("button", {name:"Load older reviews"}).click();
    await page.getByRole("button", {name:"Switch " + scope}).click();
    await page.getByText("Quality 90", {exact:true}).waitFor();
    await page.getByRole("button", {name:"Deliver delayed page"}).click();
    await page.getByText("Delayed page delivered", {exact:true}).waitFor();
    assert.equal(await page.getByText("Quality 17", {exact:true}).count(), 0, "Old page leaked after switching " + scope);
    assert.equal(await page.getByText("Quality 72", {exact:true}).count(), 0);
    assert.equal(await page.getByRole("button", {name:"Load older reviews"}).count(), 0, "Old cursor leaked after switching " + scope);
    assert.equal(await page.getByText("Quality 90", {exact:true}).count(), 1);
    await page.close();
    console.log("Delayed page isolated across " + scope + " switch");
  }
} finally {await browser.close();}
