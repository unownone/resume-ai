import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const asset = (name) => readFile(new URL("../public/" + name, import.meta.url), "utf8");

test("llms.txt has a product heading, summary and documented public URLs", async () => {
  const body = await asset("llms.txt");
  assert.match(body, /^# Resume AI\n\n> [^\n]+\n/);
  assert.match(body, /^## Product and setup$/m);
  assert.match(body, /^## Technical reading$/m);
  assert.match(body, /^## Agent connection$/m);
  assert.doesNotMatch(body, /<!doctype|<html|<script/i);
  const links = [...body.matchAll(/^- \[[^\]]+\]\((https:\/\/[^)]+)\): /gm)].map(match => match[1]);
  assert.deepEqual(links, [
    "https://resumes.ikr.one/",
    "https://ikr.one/resume/",
    "https://ikr.one/skills/resume-ai/",
    "https://ikr.one/blog/resume-ai-import-export/",
    "https://ikr.one/blog/resume-builder-architecture/",
    "https://ikr.one/",
    "https://jobs.ikr.one/",
  ]);
  assert.equal(new Set(links).size, links.length);
});

test("llms.txt describes MCP without exposing private routes or misleading import claims", async () => {
  const body = await asset("llms.txt");
  assert.match(body, /Streamable HTTP MCP endpoint: `https:\/\/resumes\.ikr\.one\/mcp`/);
  assert.match(body, /OAuth authorization code with S256 PKCE/);
  assert.match(body, /Read access does not authorize editing or publication/);
  assert.match(body, /Direct Word-file import is not supported/);
  assert.doesNotMatch(body, /https:\/\/resumes\.ikr\.one\/(?:r\/|resumes|templates|knowledge|connect|authorize|api\/|oauth\/)/);
  assert.doesNotMatch(body, /github\.com\/unownone\/resume-ai/i);
});

test("llms discovery does not change private crawl rules or sitemap contents", async () => {
  const robots = await asset("robots.txt");
  const sitemap = await asset("sitemap.xml");
  assert.match(robots, /^User-agent: \*$/m);
  assert.match(robots, /^Allow: \/$/m);
  for (const route of ["/resumes", "/templates", "/knowledge", "/connect", "/authorize", "/api/", "/oauth/", "/mcp", "/r/"]) {
    assert.ok(robots.split(/\r?\n/).includes("Disallow: " + route), route);
  }
  assert.match(robots, /^Sitemap: https:\/\/resumes\.ikr\.one\/sitemap\.xml$/m);
  assert.deepEqual([...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(match => match[1]), ["https://resumes.ikr.one/"]);
  assert.doesNotMatch(robots, /^Disallow: \/llms\.txt$/m);
});
