// Offline only. Build the real entry point, substituting Firebase auth in memory
// for signed-in tests. Never write the test-only build to deployable assets.
import assert from "node:assert/strict";
import { build } from "vite";
import { chromium } from "playwright-core";
const origin = "https://fixture.resumes-preview.ikr.one";
const runId = "resume-ai-jev-calibration-2026-12-29-v7";
const browser = await chromium.launch({ executablePath: process.env.CHROME });
try {
  for (const signed of [false, true]) {
    const output = await build({
      logLevel: "error",
      build: { write: false },
      // Synthetic analytics config makes zero-attempt assertions meaningful.
      define: {"import.meta.env.VITE_POSTHOG_KEY":JSON.stringify("phc_fixture_only"),"import.meta.env.VITE_POSTHOG_HOST":JSON.stringify("https://analytics.fixture.invalid")},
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
 signInWithRedirect=async()=>{throw Error("Synthetic login refused")},signInWithPopup=async()=>{throw Error("Synthetic login refused")};
 export class GoogleAuthProvider {}
 export function onAuthStateChanged(_,cb){cb(sessionStorage.getItem("fixtureSignedOut")?null:{uid:sessionStorage.getItem("fixtureAccount")||"fixture",getIdToken:async()=>"fictional"});return ()=>{}}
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
      await page.addInitScript(()=>{
        window.__operatorSignInMarkerAttempts=0;
        const set=Storage.prototype.setItem;
        Storage.prototype.setItem=function(key,value){
          if(key==="resume-ai:sign-in-attempt")window.__operatorSignInMarkerAttempts++;
          return set.call(this,key,value);
        };
      });
      const requests = [], telemetryAttempts = [],
        errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      let probes = 0;
      let mode = "expired";
      let lastExpiry=0;
      const metadata=()=>({
        state:"ready",expiresAt:(lastExpiry=Date.now()+(mode==="expired"?-1000:600000)),
        runId,model:"jev-1.16.0",maxCalls:16,maxReservedInputTokens:1024000,
        standardMaxUsdMicros:43008,keyPresent:true,appAllowanceReady:mode!=="spent",
      });
      await page.route("**/*", (route) => {
        const req = route.request(),
          u = new URL(req.url()),
          p = u.pathname;
        // Record attempted telemetry, rather than reporting blocked requests
        // as zero. All other non-fixture origins are also denied by this
        // offline browser harness; no actual provider/auth/analytics traffic.
        if (/posthog|google-analytics|googletagmanager|analytics\.fixture\.invalid/i.test(u.hostname)||p==="/ingest"||p.startsWith("/ingest/")) {
          telemetryAttempts.push({host:u.hostname,path:p,method:req.method()});
          return route.abort();
        }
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
        if (p.startsWith("/api/")) {
          assert.equal(req.headers().origin, origin);
          assert.equal(req.headers()["content-type"], "application/json");
          const mismatch = mode === "lookup" || mode === "fence";
          const miss = () =>
            route.fulfill({
              status: 404,
              json: {
                error: mode === "lookup" ? "OPERATOR_UNAVAILABLE" : "NOT_FOUND",
              },
            });

          const reading = p === "/api/__review-calibration/diagnostic";
          assert.equal(req.postData(), null);
          assert.equal(req.method(), "POST");
          assert.equal(req.headers().authorization, "Bearer fictional");
          if (reading) {
            probes++;
            assert.equal(req.headers()["x-calibration-confirmation"], undefined);
          } else {
            assert.equal(p, "/api/__review-calibration/run");
            if (req.headers()["x-calibration-confirmation"] === "CHECK_TRANSPORT_ONLY") {
              requests.push({ action:"transport", runId });
              if (mode === "lost") return route.abort();
              if (mismatch) return miss();
              return route.fulfill({json:{code:"TRANSPORT_OK",approval:metadata()}});
            }
            assert.equal(req.headers()["x-calibration-confirmation"], "RUN_SYNTHETIC_PROMO_ONLY");
            assert.equal(req.headers()["x-calibration-run-id"],runId);
            assert.equal(req.headers()["x-calibration-expires-at"],String(lastExpiry));
          }
          const body = reading
            ? { action: "preflight", runId }
            : { action: "run", runId, confirm: "RUN_SYNTHETIC_PROMO_ONLY" };
          requests.push(body);
          if (mismatch) return miss();
          if (mode === "redirect")
            return route.fulfill({
              status: 302,
              headers: { location: origin + "/fixture-login" },
            });
          if (mode === "lost") return route.abort();
          if (body.action === "run" && width === 1440)
            return route.fulfill({
              json: {
                runId,
                model: "jev-1.16.0",
                maxCalls: 16,
                standardMaxUsdMicros: 43008,
                status: "completed",
                reservedCalls: 13,
                meteredInputTokens: 123,
                unmeteredCalls: 0,
                observedListRateEstimateUsdMicros: 6,
                billedUsdMicros: null,
              },
            });
          if (body.action === "run" && width === 320) return route.abort();
          if (body.action === "run")
            return route.fulfill({
              status: 401,
              json: { error: "AUTH_REQUIRED" },
            });
          if (mode === "denied")
            return route.fulfill({ status: 403, json: { error: "DENIED" } });
          return route.fulfill({
            json: { code:"DIAGNOSTIC_OK", approval:metadata() },
          });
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
      await page.goto(origin + "/__review-calibration");
      const button = (name) => page.getByRole("button", { name, exact: true });
      await button(
        signed ? "Check approval" : "Continue with Google",
      ).waitFor();
      assert.deepEqual(requests, []);
      assert.equal(probes, 0);
      if (signed) {
        for (mode of ["lookup", "fence", "expired"]) {
          await button("Check route only").click();
          const text =
            mode === "lookup"
              ? "404 OPERATOR_UNAVAILABLE"
              : mode === "fence"
                ? "404 NOT_FOUND"
                : "200 DIAGNOSTIC_OK";
          await page.getByText(text).waitFor();
          if (mode !== "expired") {
            await button("Check approval").click();
            await page
              .getByText("Approval unavailable (" + text + ")")
              .waitFor();
            assert.equal(await page.getByText(text).count(), 2);
          }
          assert.equal(await button("Run once").count(), 0);
        }
        assert.equal(probes, 5);
        assert.equal(requests.length, 5);
        mode="lost";
        await button("Check run transport (no dispatch)").click();
        await page.getByText("Transport check failed (NO_HTTP_RESPONSE).").waitFor();
        mode="expired";
        await button("Check run transport (no dispatch)").click();
        await page.getByText("200 TRANSPORT_OK · No provider call.").waitFor();
        assert.equal(await button("Run once").count(),0);
        mode="lost";
        await button("Check run transport (no dispatch)").click();
        await page.getByText("Transport check failed (NO_HTTP_RESPONSE).").waitFor();
        for (mode of [
          "expired",
          "redirect",
          "denied",
          "spent",
          "lost",
          "ready",
        ]) {
          await button("Check approval").click();
          if (mode !== "ready") {
            const expected =
              mode === "lost" || mode === "redirect"
                ? "NO_HTTP_RESPONSE"
                : mode === "expired"
                  ? "200 EXPIRED"
                  : mode === "denied"
                    ? "HTTP 403"
                    : "200 NOT_READY";
            await page
              .getByText("Approval unavailable (" + expected + ")")
              .waitFor();
            assert.equal(await page.getByText("200 DIAGNOSTIC_OK").count(), 1);
            assert.equal(await button("Run once").count(), 0);
            assert.doesNotMatch(
              await page.locator("body").innerText(),
              /DENIED/,
            );
          }
        }
        const run = button("Run once");
        await run.waitFor();
        assert.equal(await run.isEnabled(), false);
        assert.equal(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
          true,
        );
        await page.getByRole("checkbox").click();
        assert.equal(await run.isEnabled(),false);
        await button("Check run transport (no dispatch)").click();
        await page.getByText("200 TRANSPORT_OK · No provider call.").waitFor();
        assert.equal(await run.isEnabled(),false); // probe revokes previous consent
        const proofKey="resume-ai:calibration-proof:v7";
        const readProof=()=>page.evaluate(k=>JSON.parse(sessionStorage.getItem(k)||"null"),proofKey);
        const proof=await readProof();
        assert.equal(proof.approval.runId,runId);
        assert.equal(proof.approval.expiresAt,lastExpiry);
        assert.equal(proof.uid,"fixture");
        assert.deepEqual(Object.keys(proof).sort(),["approval","build","checkedAt","uid"]);
        assert.doesNotMatch(JSON.stringify(proof),/fictional|confirmed|confirm|authorization/i);
        // Normal reload restores only the proof, never consent or a POST.
        await page.getByRole("checkbox").click();
        assert.equal(await run.isEnabled(),true);
        const beforeReload=requests.length;
        await page.reload();
        await run.waitFor();
        assert.equal(requests.length,beforeReload);
        assert.equal(await run.isEnabled(),false);
        assert.equal(await page.getByRole("checkbox").isChecked(),false);
        if(width===1440) {
          // A different authenticated account cannot restore the old proof.
          await page.evaluate(()=>sessionStorage.setItem("fixtureAccount","other"));
          await page.reload();
          await button("Check approval").waitFor();
          assert.equal(await readProof(),null);
          assert.equal(await run.count(),0);
          await page.evaluate(()=>sessionStorage.removeItem("fixtureAccount"));
          await page.reload();
          await button("Check approval").waitFor();
          await button("Check run transport (no dispatch)").click();
          await run.waitFor();
          // An expired or other-build proof is rejected on reload.
          await page.evaluate(k=>{const x=JSON.parse(sessionStorage.getItem(k));x.approval.expiresAt=Date.now()-1;sessionStorage.setItem(k,JSON.stringify(x))},proofKey);
          await page.reload();await button("Check approval").waitFor();
          assert.equal(await readProof(),null);
          await button("Check run transport (no dispatch)").click();await run.waitFor();
          await page.evaluate(k=>{const x=JSON.parse(sessionStorage.getItem(k));x.build="other-build";sessionStorage.setItem(k,JSON.stringify(x))},proofKey);
          await page.reload();await button("Check approval").waitFor();
          assert.equal(await readProof(),null);
          await button("Check run transport (no dispatch)").click();await run.waitFor();
        }
        await page.getByRole("checkbox").click();
        assert.equal(await run.isEnabled(),true);
        await run.evaluate((b) => {
          b.click();
          b.click();
        });
        await page
          .getByText(
            width === 1440
              ? /Run completed/
              : width === 390
                ? /No dispatch by this request .*401 AUTH_REQUIRED/
                : /Run unconfirmed/,
          )
          .waitFor();
        assert.deepEqual(requests, [
          ...Array(5).fill({ action: "preflight", runId }),
          { action: "transport", runId },
          { action: "transport", runId },
          { action: "transport", runId },
          ...Array(6).fill({ action: "preflight", runId }),
          { action: "transport", runId },
          ...(width===1440?Array(3).fill({action:"transport",runId}):[]),
          { action: "run", runId, confirm: "RUN_SYNTHETIC_PROMO_ONLY" },
        ]);
        assert.equal(await readProof(),null);
        assert.equal(await button("Check approval").isEnabled(), false);
        const afterRun=requests.length;
        await page.reload();
        await button("Check approval").waitFor();
        assert.equal(requests.length,afterRun);
        assert.equal(await run.count(),0);
      }
      if(signed) {
        // Exercise the preview operator login failure with synthetic auth,
        // not a live Google popup or any production identity.
        await page.evaluate(()=>sessionStorage.setItem("fixtureSignedOut","1"));
        await page.reload();
        await button("Continue with Google").waitFor();
        assert.equal(await page.evaluate(()=>sessionStorage.getItem("resume-ai:sign-in-attempt")),null);
        await button("Continue with Google").click();
        await page.getByText("Google sign-in didn’t finish. Try again.",{exact:true}).waitFor();
        assert.equal(await page.evaluate(()=>sessionStorage.getItem("resume-ai:sign-in-attempt")),null);
        assert.equal(await page.evaluate(()=>window.__operatorSignInMarkerAttempts),0);
      }
      assert.deepEqual(telemetryAttempts, []);
      assert.deepEqual(errors, []);
      console.log(
        width,
        signed ? "synthetic operator" : "unmodified signed-out bundle",
        "passed",
      );
      await page.close();
    }
  }
} finally {
  await browser.close();
}
