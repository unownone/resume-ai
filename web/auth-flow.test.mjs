import test from "node:test";
import assert from "node:assert/strict";
import { configuredAuth, canKeepRedirectState, googleSignIn, isCloudflareResumePreview, loginErrorMessage, previewAuthConfig } from "./auth-flow.ts";

const makeBrowser = ({ mobile = false, throwingStorage = false } = {}) => {
  const values = new Map();
  return {
    navigator: { userAgent: mobile ? "iPhone" : "Desktop" },
    location: { protocol: "https:", host: "app.example.test" },
    get sessionStorage() {
      if (throwingStorage) throw new DOMException("Storage disabled", "SecurityError");
      return {
        setItem: (key, value) => values.set(key, value),
        getItem: (key) => values.get(key),
        removeItem: (key) => values.delete(key),
      };
    },
    values,
  };
};

function firebase({ popupError, callbackError } = {}) {
  const calls = [];
  class GoogleAuthProvider {}
  return {
    calls,
    GoogleAuthProvider,
    async signInWithPopup(service, provider) {
      calls.push(["popup", service, provider instanceof GoogleAuthProvider]);
      if (popupError) throw popupError;
      return "popup-result";
    },
    async signInWithRedirect(service, provider) {
      calls.push(["redirect", service, provider instanceof GoogleAuthProvider]);
      return "redirect-start";
    },
    async getRedirectResult(service) {
      calls.push(["callback", service]);
      if (callbackError) throw callbackError;
      return { user: { uid: "test-user" } };
    },
  };
}

test("only an explicitly enabled HTTPS build replaces the auth domain", () => {
  const config = { projectId: "example", authDomain: "example.firebaseapp.com" };
  const browser = makeBrowser();
  assert.deepEqual(configuredAuth(config, browser, true), {
    ...config, authDomain: "app.example.test",
  });
  assert.equal(configuredAuth(config, browser, false), config);
  browser.location.protocol = "http:";
  assert.equal(configuredAuth(config, browser, true), config);
});

test("mobile sign-in and callback use Firebase on the tested session", async () => {
  const browser = makeBrowser({ mobile: true });
  const sdk = firebase();
  const service = Symbol("authentication service");
  const flow = googleSignIn(sdk, service, browser, true);
  assert.equal(await flow.login(), "redirect-start");
  assert.deepEqual(await flow.completeRedirect(), { user: { uid: "test-user" } });
  assert.deepEqual(sdk.calls, [["redirect", service, true], ["callback", service]]);
  assert.equal(browser.values.size, 0);
});

test("a denied getter or a storage quota error does not attempt same-tab redirect", async () => {
  const browser = makeBrowser({ mobile: true, throwingStorage: true });
  const denied = Object.assign(new Error("private details"), { code: "auth/web-storage-unsupported" });
  const sdk = firebase({ popupError: denied });
  const flow = googleSignIn(sdk, null, browser, true);
  assert.equal(canKeepRedirectState(browser), false);
  assert.equal(canKeepRedirectState({
    sessionStorage: { setItem() { throw new DOMException("Full", "QuotaExceededError"); } },
  }), false);
  assert.equal(await flow.completeRedirect(), null);
  await assert.rejects(() => flow.login(), error => error === denied);
  assert.deepEqual(sdk.calls, [["popup", null, true]]);
  assert.match(loginErrorMessage(denied), /normal Safari or Chrome tab/);
});

test("desktop preserves popup, blocked popup redirects only on the configured origin, and closing it does not redirect", async () => {
  const browser = makeBrowser();
  const blocked = Object.assign(new Error(), { code: "auth/popup-blocked" });
  const closed = Object.assign(new Error(), { code: "auth/popup-closed-by-user" });
  let sdk = firebase();
  assert.equal(await googleSignIn(sdk, 1, browser, true).login(), "popup-result");
  sdk = firebase({ popupError: blocked });
  assert.equal(await googleSignIn(sdk, 1, browser, true).login(), "redirect-start");
  sdk = firebase({ popupError: blocked });
  await assert.rejects(() => googleSignIn(sdk, 1, browser, false).login(), error => error === blocked);
  assert.deepEqual(sdk.calls, [["popup", 1, true]]);
  sdk = firebase({ popupError: closed });
  await assert.rejects(() => googleSignIn(sdk, 1, browser, true).login(), error => error === closed);
  assert.deepEqual(sdk.calls, [["popup", 1, true]]);
  assert.equal(loginErrorMessage(closed), "");
});

test("a failed Firebase callback is never reported as a signed-in user", async () => {
  const failure = Object.assign(new Error("private details"), { code: "auth/network-request-failed" });
  const sdk = firebase({ callbackError: failure });
  const flow = googleSignIn(sdk, 1, makeBrowser(), true);
  await assert.rejects(() => flow.completeRedirect(), error => error === failure);
  assert.match(loginErrorMessage(failure), /Check your connection/);
});

test("Cloudflare previews use runtime staging config or fail closed", async () => {
  assert(isCloudflareResumePreview("abc123.resumes-preview.ikr.one"));
  assert(!isCloudflareResumePreview("resumes.ikr.one"));
  assert(!isCloudflareResumePreview("abc.resumes-preview.ikr.one.example.org"));
  const staging = { apiKey: "synthetic", appId: "synthetic", projectId: "jobos-staging", authDomain: "jobos-staging.firebaseapp.com" };
  assert.deepEqual(await previewAuthConfig(async (path, options) => {
    assert.equal(path, "/api/auth-config");
    assert.equal(options.credentials, "same-origin");
    assert.equal(options.redirect, "error");
    return Response.json(staging);
  }), staging);
  await assert.rejects(previewAuthConfig(async () => Response.json({ ...staging, projectId: "jobos-509314" })), /must use staging/);
  await assert.rejects(previewAuthConfig(async () => new Response(null, { status: 403 })), /unavailable/);
});
