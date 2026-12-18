import test from "node:test";
import assert from "node:assert/strict";
import { firebaseAuthHelper } from "./firebase-auth-helper.mjs";

test("only configured auth-helper endpoints reach Firebase; normal routes stay with the app", async () => {
  const neverFetch = () => assert.fail("unexpected upstream request");
  const request = path => new Request(`https://app.example.test${path}`);
  assert.equal(await firebaseAuthHelper(request("/api/workspace"), "test-project", neverFetch), null);
  assert.equal((await firebaseAuthHelper(request("/__/auth/unknown.js"), "test-project", neverFetch)).status, 404);
  assert.equal((await firebaseAuthHelper(request("/__/auth/handler"), undefined, neverFetch)).status, 503);
  assert.equal((await firebaseAuthHelper(new Request("https://app.example.test/__/auth/handler", { method: "PUT" }), "test-project", neverFetch)).status, 405);
});

test("Firebase helper preserves the callback method, query, body and content type without app credentials", async () => {
  const request = new Request("https://app.example.test/__/auth/handler?mode=signIn", {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      authorization: "test-workspace-bearer",
      cookie: "test-workspace-cookie",
    },
    body: "state=test",
  });
  let invoked = false;
  const response = await firebaseAuthHelper(request, "test-project", async (upstream, init) => {
    invoked = true;
    assert.equal(upstream.href, "https://test-project.firebaseapp.com/__/auth/handler?mode=signIn");
    assert.equal(init.redirect, "manual");
    assert.equal(init.method, "POST");
    assert.equal(init.headers.get("content-type"), "application/x-www-form-urlencoded");
    assert.equal(init.headers.has("authorization"), false);
    assert.equal(init.headers.has("cookie"), false);
    assert.equal(await new Response(init.body).text(), "state=test");
    return new Response("<!doctype html>", { headers: {
      "content-type": "text/html",
      "set-cookie": "provider-cookie=test",
      "cache-control": "public, max-age=300",
    } });
  });
  assert.equal(invoked, true);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "text/html");
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.equal(response.headers.has("set-cookie"), false);
  assert.equal(await response.text(), "<!doctype html>");
});

test("the first-party Firebase config endpoint is forwarded with GET", async () => {
  const response = await firebaseAuthHelper(new Request("https://app.example.test/__/firebase/init.json"), "test-project", async (url, init) => {
    assert.equal(url.pathname, "/__/firebase/init.json");
    assert.equal(init.body, undefined);
    assert.equal(init.method, "GET");
    return Response.json({ projectId: "test-project" });
  });
  assert.deepEqual(await response.json(), { projectId: "test-project" });
});
