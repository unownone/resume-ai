// Run against a fresh local Vite demo database only. A scripted MCP client
// submits a deterministic edit. No external model or user data is used.
import { chromium } from "playwright-core";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { auth } from "@modelcontextprotocol/sdk/client/auth.js";
import { mkdirSync, appendFileSync } from "node:fs";
const origin = "http://127.0.0.1:5199",
  serverUrl = new URL("/mcp", origin);
const dir = process.env.DEMO_DIR || "/tmp/resume-take";
mkdirSync(dir, { recursive: true });
let info, token, verifier, login;
const redirectUrl = "http://127.0.0.1:3999/return",
  scope = "read write";
const provider = {
  redirectUrl,
  clientMetadata: {
    client_name: "Resume review · demo client",
    redirect_uris: [redirectUrl],
    token_endpoint_auth_method: "none",
    grant_types: ["authorization_code"],
    response_types: ["code"],
    scope,
  },
  state: () => "demo-session",
  clientInformation: () => info,
  saveClientInformation: (v) => {
    info = v;
  },
  tokens: () => token,
  saveTokens: (v) => {
    token = v;
  },
  codeVerifier: () => verifier,
  saveCodeVerifier: (v) => {
    verifier = v;
  },
  redirectToAuthorization: (url) => {
    login = url;
  },
};
const options = {
  serverUrl,
  scope,
  resourceMetadataUrl: new URL(
    "/.well-known/oauth-protected-resource/mcp",
    origin,
  ),
};
await auth(provider, options);
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
const size = { width: 1440, height: 960 };
const ctx = await browser.newContext({
  permissions: ["clipboard-read", "clipboard-write"],
  viewport: size,
  recordVideo: { dir, size },
});
const page = await ctx.newPage();
page.setDefaultTimeout(10000);
page.on("pageerror", (e) => console.error(e.message));
let sequence = 0;
await page.exposeFunction("logAction", (event) =>
  appendFileSync(
    dir + "/actions.jsonl",
    JSON.stringify({ sequence: ++sequence, ...event }) + "\n",
  ),
);
await page.addInitScript(() => {
  for (const type of ["click", "keydown", "scroll", "pointerdown", "pointerup"])
    addEventListener(
      type,
      (e) =>
        window.logAction({
          type,
          timestampMs: performance.timeOrigin + e.timeStamp,
          x: e.clientX,
          y: e.clientY,
          scroll: e.target?.scrollTop,
        }),
      true,
    );
});
const wait = (ms) => page.waitForTimeout(ms);
const button = (name, root = page) =>
  root.getByRole("button", { name, exact: true }).first();
const click = async (loc) => {
  await loc.click();
  await wait(750);
};
const dialog = page.getByRole("dialog");
const client = new Client({ name: "demo", version: "1" });
try {
  let callback;
  await page.route(redirectUrl + "**", async (route) => {
    callback = new URL(route.request().url());
    await route.fulfill({ status: 302, headers: { location: origin } });
  });
  await page.goto(String(login));
  await button("Allow access").waitFor();
  await wait(1700);
  await click(button("Allow access"));
  await page.waitForURL(origin + "/");
  if (callback.searchParams.get("state") !== "demo-session")
    throw Error("State mismatch");
  await auth(provider, {
    ...options,
    authorizationCode: callback.searchParams.get("code"),
  });
  await client.connect(
    new StreamableHTTPClientTransport(serverUrl, { authProvider: provider }),
  );
  const call = async (name, args = {}) => {
    const r = await client.callTool({ name, arguments: args });
    if (r.isError) throw Error(r.content[0].text);
    return JSON.parse(r.content[0].text);
  };
  await page.locator(".resume-sheet").first().waitFor({ state: "attached" });
  await page.evaluate(() => document.fonts.ready);
  await wait(1300);
  await page.screenshot({ path: dir + "/desktop.png" });
  console.log("editor ready");
  await click(button("Fork resume"));
  await dialog.locator("input").fill("");
  await dialog
    .locator("input")
    .pressSequentially("Design lead · Healthcare", { delay: 62 });
  await click(button("Fork resume", dialog));
  await wait(650);
  await click(
    page
      .locator(".resume-preview .sheet-block")
      .filter({ hasText: "Redesigned the intake" })
      .first(),
  );
  await click(page.getByRole("button", { name: "More block actions", exact: true }));
  await click(page.getByRole("button", { name: "Copy block ID", exact: true }));
  const reference = await page.evaluate(() => navigator.clipboard.readText());
  const { node } = await call("block_get", { reference });
  if (!node.text.includes("intake")) throw Error("Wrong block");
  await call("block_propose", {
    reference,
    instruction: "Make this shorter. Keep both numbers.",
    edits: [
      {
        blockId: node.id,
        text: "Cut patient registration time from nine minutes to six by simplifying intake.",
      },
    ],
  });
  await wait(3000);
  if (!(await button("Apply change").isVisible()))
    await click(page.getByRole("button", { name: /History/ }).first());
  console.log(
    "proposal",
    (await page.locator("body").innerText()).slice(0, 600),
  );
  await click(page.getByRole("button", { name: /Apply|Accept/ }).first());
  await wait(1100);
  await click(button("Content"));
  await wait(850);
  await page.pdf({
    path: dir + "/resume.pdf",
    preferCSSPageSize: true,
    printBackground: true,
  });
  await click(page.getByRole("button", { name: /dark mode/i }).first());
  await wait(1200);
  await page.screenshot({ path: dir + "/dark.png" });
  await click(button("Publish"));
  await click(button("Publish publicly", dialog));
  await wait(1000);
  await page.goto(origin + "/r/design-lead-healthcare");
  await page
    .getByText("Cut patient registration", { exact: false })
    .first()
    .waitFor({ state: "attached" });
  await wait(1800);
  const published = page.locator(".preview-frame .sheet-action").filter({hasText:"Cut patient registration"}).first();
  await published.hover();
  await click(published.locator(".sheet-copy"));
  const publicRef = await page.evaluate(()=>navigator.clipboard.readText());
  if((await call("block_get",{reference:publicRef})).state!=="published")throw Error("Expected published ID");
  console.log("complete");
} catch (e) {
  console.log((await page.locator("body").innerText()).slice(0, 800));
  await page.screenshot({ path: dir + "/failure.png" });
  throw e;
} finally {
  await client.close();
  await ctx.close();
  await browser.close();
}
