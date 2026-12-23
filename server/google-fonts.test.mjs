import test from "node:test";
import assert from "node:assert/strict";
import { googleFontCatalog, isResumeFont, pdfSupportedFamily, safeGoogleFontSource } from "../packages/fonts/catalog.ts";
import { parseGoogleFontCss, googleFontCssUrl, serveGoogleFont } from "./google-fonts.ts";
import { resumeFont } from "./resume-contract.ts";
import { usedRemoteFamilies } from "../web/remote-resume-fonts.ts";

const regular = "https://fonts.gstatic.com/s/roboto/v51/regular_9-1.ttf";
const italic = "https://fonts.gstatic.com/s/roboto/v51/italic.woff";
const fixture = (src = regular) => '@font-face { font-family: "Roboto"; font-style: normal; font-weight: 400; src: url(' + src + ') format("truetype"); }';
const familyRequest = (family) => new Request("https://resumes.example/api/google-font?" + new URLSearchParams({ family }));
test("full official catalog validates document and MCP-facing family names", () => {
  assert.ok(googleFontCatalog.length > 1800);
  for (const name of ["Roboto", "Lora", "Noto Sans JP", "Molle", "Bungee Spice", "Instrument Sans"]) {
    assert.equal(isResumeFont(name), true);
    assert.equal(resumeFont.parse(name), name);
  }
  assert.equal(pdfSupportedFamily("Bungee Spice"), false);
  assert.equal(pdfSupportedFamily("Roboto"), true);
  for (const value of ['Bad\\command', 'Roboto}\\input{file', 'url(https://evil.invalid)', {}, 'https://example.com']) {
    assert.equal(resumeFont.safeParse(value).success, false);
  }
  assert.deepEqual(usedRemoteFamilies("Roboto", [
    { style: { font: "Lora" }, typography: { font: "Noto Sans JP" } },
    { hidden: true, typography: { font: "Molle" } },
  ]), ["Roboto", "Lora", "Noto Sans JP"]);
});

test("static resolver accepts only whole font faces from the Google font host", () => {
  const url = googleFontCssUrl("Roboto");
  assert.equal(url.origin, "https://fonts.googleapis.com");
  assert.match(url.searchParams.get("family"), /^Roboto:ital,wght@0,100;.*1,900$/u);
  assert.ok(googleFontCssUrl("Molle").href.includes("Molle"));
  const css = fixture() +
    "@font-face { font-family: 'Roboto'; font-style: italic; font-weight: 700; src: url('" + italic + "') format('woff'); }";
  assert.deepEqual(parseGoogleFontCss(css, "Roboto"), [
    { style: "normal", weight: 400, src: regular }, { style: "italic", weight: 700, src: italic },
  ]);
  for (const src of ["https://fonts.gstatic.com.bad.invalid/s/roboto/v51/regular.ttf", "http://fonts.gstatic.com/s/roboto/v51/regular.ttf",
    "https://fonts.gstatic.com/s/roboto/v51/regular.woff2", "https://evil.invalid/s/roboto/v51/regular.ttf", regular + "?tracking=1"]) {
    assert.equal(safeGoogleFontSource(src), false);
    assert.deepEqual(parseGoogleFontCss(fixture(src), "Roboto"), []);
  }
  assert.deepEqual(parseGoogleFontCss(fixture().replace("}", "unicode-range: U+1234; }"), "Roboto"), []);
  assert.deepEqual(parseGoogleFontCss(fixture().replace("Roboto", "Lora"), "Roboto"), []);
});

test("font route blocks arbitrary families/forwarding and reports upstream failure", async () => {
  let requests = 0;
  const upstream = async (url, init) => {
    requests++;
    assert.equal(url.origin, "https://fonts.googleapis.com");
    assert.equal(init.redirect, "error");
    assert.equal(Object.keys(init.headers).length, 2);
    assert.equal(init.headers["User-Agent"], "ResumeAI/1.0");
    return new Response(fixture());
  };
  const unknown = await serveGoogleFont(familyRequest("https://private.invalid/a.ttf"), upstream);
  assert.equal(unknown.status, 404);
  assert.equal(requests, 0);
  const res = await serveGoogleFont(familyRequest("Roboto"), upstream);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { faces: [{ style: "normal", weight: 400, src: regular }] });
  assert.equal(requests, 1);
  const failure = await serveGoogleFont(familyRequest("Roboto"), async () => new Response("bad", { status: 503 }));
  assert.equal(failure.status, 502);
  assert.equal(failure.headers.get("Cache-Control"), "no-store");
  const overLimit = await serveGoogleFont(familyRequest("Roboto"), async () => new Response("x".repeat(97000)));
  assert.equal(overLimit.status, 502);
});

test("remote date family is loaded for visible rendered dates only", () => {
  const role = { id: "date", type: "role", text: "Synthetic Engineer", dates: "2020–2025" };
  const legacy = { id: "legacy", type: "role", text: "Synthetic Engineer | 2020–2025" };
  assert.deepEqual(usedRemoteFamilies("Inter", [role], "Roboto"), ["Roboto"]);
  assert.deepEqual(usedRemoteFamilies("Inter", [legacy], "Roboto"), ["Roboto"]);
  assert.deepEqual(usedRemoteFamilies("Inter", [{ ...role, hidden: true }], "Roboto"), []);
  assert.deepEqual(usedRemoteFamilies("Inter", [{ ...role, dates: undefined }], "Roboto"), []);
});

test("pinned whole Noto Sans and Space Grotesk remain available when Google CSS is down", async () => {
  const { readFile } = await import("node:fs/promises");
  const { createHash } = await import("node:crypto");
  const { default: manifest } = await import("../packages/fonts/pinned.json", { with: { type: "json" } });
  assert.deepEqual(Object.keys(manifest), ["Noto Sans", "Space Grotesk"]);
  for (const [family, pinned] of Object.entries(manifest)) {
    const response = await serveGoogleFont(familyRequest(family), () => assert.fail("No upstream request expected"));
    assert.equal(response.status, 200);
    const { faces } = await response.json();
    assert.equal(faces.length, family === "Noto Sans" ? 18 : 5);
    for (const [index, { src }] of faces.entries()) {
      assert.match(src, /^\/fonts\/pinned\/[-\da-z]+\.woff$/);
      const bytes = await readFile(new URL("../public" + src, import.meta.url));
      assert.equal(createHash("sha256").update(bytes).digest("hex"), pinned[index].sha256);
    }
  }
});

test("official pinned Raleway remains available without a Google network request",async()=>{
 const response=await serveGoogleFont(familyRequest("Raleway"),()=>assert.fail("No upstream request expected"));
 assert.equal(response.status,200);
 const {faces}=await response.json();
 assert.equal(faces.length,18);
 assert.ok(faces.every(face=>face.src.startsWith("/fonts/portable/raleway-")));
 assert.ok(faces.some(face=>face.weight===400&&face.style==="italic"));
});
