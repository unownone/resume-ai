import "@unownone/destiny/style.css";
import { Alert, AlertDescription, Button, Card as DestinyCard, Spinner } from "@unownone/destiny";
import { Surface } from "./Surface.tsx";
import firebaseDefaults from "./firebase-public.json";
import { configuredAuth, googleSignIn, isCloudflareResumePreview, loginErrorMessage, previewAuthConfig } from "./auth-flow.ts";
import { blockReference } from "../packages/domain/reference.ts";
import React, { lazy, Suspense, useState, useEffect, useRef } from "react";
import type { ReactNode } from "react";
import type { User } from "firebase/auth";
import type { FirebaseOptions } from "firebase/app";
import { consentData, errorText, failureField, isWorkspace, jsonObject, previewData, requiredString, workspaceData } from "./api-contract.ts";
import { workspaceResult } from "./workspace-actions.ts";
import type { WorkspaceAction, WorkspaceArgs, WorkspaceResult } from "./workspace-actions.ts";
import type { Consent, Workspace } from "./api-contract.ts";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/instrument-sans";
import "@fontsource-variable/source-serif-4";
import "@fontsource-variable/inter";
import PublicResumeReader from "./PublicResumeReader.tsx";
import ResumePdfExport from "./ResumePdfExport.tsx";
import Preview from "./Preview.tsx";
import "./auth.css";
import { advanceWorkspace, makeWorkspaceRevalidator } from "./workspace-state.ts";
const App = lazy(() => import("./App.tsx"));
const dev = import.meta.env.DEV;
const query = new URLSearchParams(location.search);
const publicPath = location.pathname.startsWith("/r/");
const preview = query.has("revision") && query.has("draft");
const consent = location.pathname === "/authorize";
type Identity = { uid: string | null };
type Account = { uid: string; name: string | null; email: string | null };
type SnapshotData =
  | { kind: "workspace"; value: Workspace; version: number }
  | { kind: "preview"; value: ReturnType<typeof previewData>; version: number }
  | { kind: "consent"; value: Consent; version: 0 };
let session: User | null = null;
async function authOptions(raw: string): Promise<FirebaseOptions> {
  const input: unknown = JSON.parse(raw);
  if (!jsonObject(input)) throw Error("Firebase configuration is invalid.");
  return input as FirebaseOptions;
}
async function api(path: string, body?: Record<string, unknown> | null, method = body ? "POST" : "GET"): Promise<unknown> {
  const headers = new Headers({ "Content-Type": "application/json" });
  const account = session;
  if (!dev && !account) {
    throw Object.assign(new Error("Please sign in again."), { status: 401 });
  }
  async function request(force = false) {
    if (!dev && !account) throw Error("Please sign in again.");
    headers.set("Authorization", "Bearer " + (dev ? "dev" : await account?.getIdToken(force)));
    if (!dev && session !== account) throw Error("Account changed; please try again.");
    return fetch(path, { method, headers, body: body && JSON.stringify(body) });
  }
  let response = await request();
  if (response.status === 401 && !dev && session === account) {
    // The worker rejects unauthorized requests before the route runs.
    response = await request(true);
  }
  const value: unknown = await response.json().catch(() => null);
  if (!response.ok || value === null) {
    const message = jsonObject(value)?.error;
    throw Object.assign(new Error(typeof message === "string" ? message : "Unable to connect"), { status: response.status });
  }
  return value;
}
function Card({ children }: { children: ReactNode }) {
  return (
    <Surface className="gate">
      <DestinyCard>
        <strong>resume.ai</strong>
        {children}
      </DestinyCard>
    </Surface>
  );
}
function WorkspaceLoading() {
  return <Surface className="initial-loading" aria-busy="true"><p role="status"><Spinner aria-hidden="true" /> Opening workspace…</p></Surface>;
}
function Root() {
  const [notice, showNotice] = useState("");
  async function copyBlock(id: string) {
    if (state?.kind !== "preview") return;
    const ref = blockReference(state.value, id, "draft");
    try {
      await navigator.clipboard.writeText(ref);
      showNotice("Block ID copied");
      setTimeout(() => showNotice(""), 2400);
    } catch {
      window.prompt("Copy this resume block ID", ref);
    }
  }
  const [user, setUser] = useState<Account | null>(
    dev ? { uid: "dev-demo", name: "Sam Rivera", email: "sam@example.com" } : null,
  );
  const [authenticated, setAuthenticated] = useState(dev);
  const [snapshot, setSnapshot] = useState<{ owner: Identity; value: SnapshotData } | null>(null),
    [error, fail] = useState(""),
    [auth, setAuth] = useState<{ login: () => Promise<void>; logout: () => Promise<void> } | null>(null);
  const identity = useRef<Identity>({ uid: dev ? "dev-demo" : null });
  const scope = identity.current;
  const owner = scope.uid;
  const state = snapshot?.owner === scope ? snapshot.value : null;
  const [loginError, setLoginError] = useState("");
  const [loginPending, setLoginPending] = useState(false);
  useEffect(() => {
    if (dev) return;
    document.title = "Resume AI · Workspace";
    const config = import.meta.env.VITE_FIREBASE_CONFIG || (import.meta.env.PROD && JSON.stringify(firebaseDefaults));
    const cloudflarePreview = isCloudflareResumePreview(window.location.hostname);
    if (!cloudflarePreview && !config) {
      fail("Firebase configuration is missing.");
      return;
    }
    Promise.all([
      import("firebase/app"), import("firebase/auth"),
      cloudflarePreview ? previewAuthConfig() : authOptions(String(config)),
    ])
      .then(([app, f, options]) => {
        const sameOrigin = !cloudflarePreview && import.meta.env.VITE_FIREBASE_SAME_ORIGIN_AUTH === "1"
          && window.location.protocol === "https:";
        const service = f.getAuth(app.initializeApp(
          configuredAuth(options, window, sameOrigin),
        ));
        const flow = googleSignIn(f, service, window, sameOrigin);
        setAuth({
          login: async () => {
            setLoginError("");
            setLoginPending(true);
            try {
              await flow.login();
            } catch (e) {
              setLoginError(loginErrorMessage(e));
            } finally {
              setLoginPending(false);
            }
          },
          logout: () => f.signOut(service),
        });
        // Firebase owns the callback, CSRF checks, and provider credentials.
        flow.completeRedirect().catch((e) => setLoginError(loginErrorMessage(e)));
        f.onAuthStateChanged(service, (u) => {
          session = u;
          const uid = u?.uid ?? null;
          if (identity.current.uid !== uid) {
            identity.current = { uid };
            setSnapshot(null);
            fail("");
          }
          setAuthenticated(true);
          setUser(u ? { uid: u.uid, name: u.displayName, email: u.email } : null);
        });
      })
      .catch((e) => fail(errorText(e)));
  }, []);
  const update = (s: SnapshotData, expected: Identity) => {
    if (identity.current === expected)
      setSnapshot((before) =>
        identity.current === expected ? advanceWorkspace(before, s, expected) : before,
      );
  };
  async function call<K extends WorkspaceAction>(key: K, ...[args]: WorkspaceArgs<K>): Promise<WorkspaceResult<K>> {
    if (identity.current !== scope) throw Error("Account changed; please try again.");
    const value = key === "grants"
      ? await api("/api/grants")
      : key === "revoke"
        ? await api("/api/grants?id=" + encodeURIComponent(String(args && "id" in args ? args.id : "")), null, "DELETE")
        : await api("/api/" + key, args);
    if (identity.current !== scope) throw Error("Account changed; please try again.");
    if (isWorkspace(value)) update({ kind: "workspace", value, version: value.version }, scope);
    return workspaceResult(key, value);
  }
  useEffect(() => {
    if (!owner) return;
    let live = true;
    const expected = scope;
    const current = () => live && identity.current === expected;
    const load = async () => {
      try {
        let value: SnapshotData;
        if (preview) {
          const payload = jsonObject(await api("/api/resume_preview", {
                id: query.get("draft"),
                revision: Number(query.get("revision")),
              }))?.draft;
          const document = previewData(payload);
          value = { kind: "preview", value: document, version: document.revision };
        } else if (consent) {
          value = { kind: "consent", value: consentData(await api("/oauth/consent" + location.search)), version: 0 };
        } else {
          const snapshot = workspaceData(await api("/api/workspace", {}));
          value = { kind: "workspace", value: snapshot, version: snapshot.version };
        }
        if (current()) {
          update(value, expected);
          fail("");
        }
      } catch (e) {
        if (!current()) return;
        // Don't evict visible edits for an offline or interrupted refresh.
        if ((failureField(e, "status") === 401 || ["auth/user-token-expired", "auth/user-disabled", "auth/invalid-user-token"].includes(String(failureField(e, "code"))))) {
          identity.current = { uid: null };
          session = null;
          setSnapshot(null);
          setUser(null);
          fail("");
          // Firebase's observer will also report null when sign-out completes.
          Promise.resolve(auth?.logout?.()).catch(() => {});
        } else {
          fail(errorText(e));
        }
      }
    };
    const workspace = !preview && !consent;
    const revalidate = makeWorkspaceRevalidator(load, () => !document.hidden);
    revalidate({ initial: true });
    const refresh = () => revalidate();
    const interval = workspace ? setInterval(refresh, 30000) : undefined;
    if (workspace) {
      document.addEventListener("visibilitychange", refresh);
      window.addEventListener("focus", refresh);
      window.addEventListener("online", refresh);
    }
    return () => {
      live = false;
      clearInterval(interval);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("online", refresh);
    };
  }, [scope]);
  if (error && !state)
    return (
      <Card>
        <h1>Unable to open</h1>
        <p>{error}</p>
        <Button variant="default" onClick={() => location.reload()}>Retry</Button>
      </Card>
    );
  if (!authenticated) return <WorkspaceLoading />;
  if (!user)
    return (
      <Card>
        <h1>Your resume workspace</h1>
        <p>
          Create, fork and tailor your resumes with a connected agent or by
          hand.
        </p>
        <Button variant="default" disabled={!auth || loginPending} onClick={auth?.login}>
          {loginPending ? "Connecting…" : "Continue with Google"}
        </Button>
        {loginError && <Alert variant="destructive"><AlertDescription>{loginError}</AlertDescription></Alert>}
      </Card>
    );
  if (!state) return <WorkspaceLoading />;
  if (state.kind === "preview")
    return (
      <Surface className="reader">
        <header>
          <strong>resume.ai</strong>
          Private preview · Revision {state.value.revision}
          <ResumePdfExport draft={state.value} />
        </header>
        <Preview draft={state.value} readonly onCopyBlock={copyBlock} />
        {notice && (
          <span className="reader-notice" role="status">
            {notice}
          </span>
        )}
      </Surface>
    );
  if (state.kind === "consent") {
    const request = state.value;
    const decide = async (decision: "deny" | "allow") => {
      try {
        location.assign(
          requiredString(await api("/oauth/authorize" + location.search, { decision }), "redirect_uri"),
        );
      } catch (e) {
        fail(errorText(e));
      }
    };
    return (
      <Card>
        <h1>Connect {request.client_name}?</h1>
        <p>Signed in as {user?.email}</p>
        <p>Only approve clients you trust. The client supplied this name.</p>
        <code>{request.redirect_uri}</code>
        <ul>
          {request.scope.split(" ").map((s) => (
            <li key={s}>
              {
                ({
                  read: "Read all resumes, history and facts",
                  write: "Create, edit or delete private items",
                  selection: "Read all pending selections and propose changes",
                  publish: "Publish or revoke public links",
                } as Record<string, string>)[s]
              }
            </li>
          ))}
        </ul>
        {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
        <Button variant="secondary" onClick={() => decide("deny")}>Cancel</Button>{" "}
        <Button variant="default" onClick={() => decide("allow")}>Allow access</Button>
      </Card>
    );
  }
  return <Suspense fallback={<WorkspaceLoading />}>
    <App key={owner} owner={owner} state={state.value} call={call} user={user} logout={auth?.logout} />
  </Suspense>;
}
const rootElement = document.querySelector("#root");
if (!rootElement) throw Error("Missing application mount.");
createRoot(rootElement).render(publicPath ? <PublicResumeReader slug={location.pathname.slice(3)} /> : <Root />);
