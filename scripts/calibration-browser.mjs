// Offline only. Build the real entry point, substituting Firebase auth in memory
// for signed-in tests. Never write the test-only build to deployable assets.
import assert from "node:assert/strict";
import { build } from "vite";
import { chromium } from "playwright-core";
const origin = "https://fixture.resumes-preview.ikr.one";
const runId = "resume-ai-jev-calibration-2026-12-29-v3";
const browser = await chromium.launch({ executablePath: process.env.CHROME });
try {
  for (const signed of [false, true]) {
    const output = await build({
      logLevel: "error",
      build: { write: false },
      plugins: signed
        ? [
            {
              name: "synthetic-auth",
              enforce: "pre",
              resolveId(id) {
                if (id === "firebase/auth") return "\0fixture-auth";
              },
              load(id) {
                if (id === "\0fixture-auth")
                  return `
 export const getAuth=()=>({}), signOut=async()=>{},getRedirectResult=async()=>null,
 signInWithRedirect=async()=>{},signInWithPopup=async()=>{};
 export class GoogleAuthProvider {}
 export function onAuthStateChanged(_,cb){cb({uid:sessionStorage.getItem("fixtureAccount")||"fixture",getIdToken:async()=>"fictional"});return ()=>{}}
 `;
              },
            },
          ]
        : [],
    });
    const files = new Map(
      [output]
        .flat()
        .flatMap((v) => v.output)
        .map((f) => ["/" + f.fileName, f.code ?? f.source]),
    );
    for (const width of [1440, 390, 320]) {
      const page = await browser.newPage({
        viewport: { width, height: 800 },
        serviceWorkers: "block",
      });
      page.setDefaultTimeout(5000);
      const requests = [],errors=[];
      page.on("pageerror",e=>errors.push(e.message));
      let mode="retired";
      const metadata=()=>({state:"failed",expiresAt:Date.now()+600000,runId,model:"jev-1.16.0",maxCalls:8,maxReservedInputTokens:512000,standardMaxUsdMicros:21504,keyPresent:true,appAllowanceReady:mode==="bad-ready",report:{status:"failed",reservedCalls:3,meteredInputTokens:5876,unmeteredCalls:0,observedListRateEstimateUsdMicros:247,billedUsdMicros:null}});
      await page.route("**/*", (route) => {
        const req = route.request(),
          u = new URL(req.url()),
          p = u.pathname;
        if (u.origin !== origin) return route.abort();
        if (p === "/api/auth-config") assert.equal(req.method(), "GET");
        if (p === "/api/auth-config")
          return route.fulfill({
            json: {
              apiKey: "fictional",
              appId: "fictional",
              projectId: "jobos-staging",
              authDomain: "jobos-staging.firebaseapp.com",
            },
          });
        if(p.startsWith("/api/")) {
          assert.equal(req.headers().origin,origin);assert.equal(req.method(),"POST");assert.equal(req.postData(),null);assert.equal(req.headers().authorization,"Bearer fictional");
          const transport=p==="/api/__review-calibration/run";
          assert.ok(transport||p==="/api/__review-calibration/diagnostic");
          assert.equal(req.headers()["x-calibration-confirmation"],transport?"CHECK_TRANSPORT_ONLY":undefined);
          requests.push(p);return route.fulfill({json:{code:transport?"TRANSPORT_OK":"DIAGNOSTIC_OK",approval:metadata()}});
        }
        const html = p === "/__review-calibration";
        const body = files.get(html ? "/index.html" : p);
        if (body === undefined) return route.abort();
        return route.fulfill({
          body: Buffer.from(body),
          contentType: html
            ? "text/html"
            : p.endsWith(".css")
              ? "text/css"
              : p.endsWith(".js")
                ? "application/javascript"
                : "application/octet-stream",
        });
      });
      await page.goto(origin+"/__review-calibration");
      if(!signed) {
        await page.getByRole("button",{name:"Continue with Google"}).waitFor();
        assert.equal(requests.length,0);
      } else {
        await page.getByRole("heading",{name:"Preview calibration history"}).waitFor();
        await page.getByRole("button",{name:"Check historical record"}).click();await page.getByRole("status").filter({hasText:"DIAGNOSTIC_OK"}).waitFor();
        assert.match(await page.getByRole("status").textContent(),/Retired; no dispatch/);
        await page.getByRole("button",{name:"Check run transport (no dispatch)"}).click();await page.getByRole("status").filter({hasText:"TRANSPORT_OK"}).waitFor();
        mode="bad-ready";await page.getByRole("button",{name:"Check historical record"}).click();await page.getByRole("status").filter({hasText:"Historical record unavailable"}).waitFor();
        assert.equal(await page.getByRole("button",{name:"Run once"}).count(),0);assert.equal(requests.length,3);
      }
      assert.deepEqual(errors,[]);await page.close();console.log(`historical calibration ${signed?"signed":"guest"} ${width} read-only passed`);
    }
  }
} finally {await browser.close();}
