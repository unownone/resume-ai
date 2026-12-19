import firebaseDefaults from "./firebase-public.json";
import { configuredAuth, googleSignIn, loginErrorMessage } from "./auth-flow.mjs";
import { blockReference } from "../packages/domain/reference.mjs";
import React, { lazy, Suspense, useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/instrument-sans";
import "@fontsource-variable/source-serif-4";
import "@fontsource-variable/inter";
import Preview from "./Preview.jsx";
import PublicResumeReader from "./PublicResumeReader.jsx";
import ResumePdfExport from "./ResumePdfExport.jsx";
import "./auth.css";
import { advanceWorkspace, makeWorkspaceRevalidator } from "./workspace-state.mjs";
const App = lazy(() => import("./App.jsx"));
const dev = import.meta.env.DEV;
const query = new URLSearchParams(location.search);
const publicPath = location.pathname.startsWith("/r/");
const preview = query.has("revision") && query.has("draft");
const consent = location.pathname === "/authorize";
let session;
async function api(path, body, method = body ? "POST" : "GET") {
  const headers = { "Content-Type": "application/json" };
  const account = session;
  if (!dev && !account) {
    throw Object.assign(new Error("Please sign in again."), { status: 401 });
  }
  async function request(force = false) {
    headers.Authorization =
      "Bearer " + (dev ? "dev" : await account.getIdToken(force));
    if (!dev && session !== account) throw Error("Account changed; please try again.");
    return fetch(path, { method, headers, body: body && JSON.stringify(body) });
  }
  let response = await request();
  if (response.status === 401 && !dev && session === account) {
    // The worker rejects unauthorized requests before the route runs.
    response = await request(true);
  }
  const value = await response.json().catch(() => null);
  if (!response.ok || value === null)
    throw Object.assign(new Error(value?.error || "Unable to connect"), { status: response.status });
  return value;
}
function Card({ children }) {
  return (
    <main className="gate">
      <article>
        <strong>resume.ai</strong>
        {children}
      </article>
    </main>
  );
}
function WorkspaceLoading() {
  return (
    <main className="initial-loading" aria-busy="true">
      <p role="status">Opening workspace…</p>
    </main>
  );
}
function Root() {
  const [notice, showNotice] = useState("");
  async function copyBlock(id) {
    const ref = blockReference(state, id, "draft");
    try {
      await navigator.clipboard.writeText(ref);
      showNotice("Block ID copied");
      setTimeout(() => showNotice(""), 2400);
    } catch {
      window.prompt("Copy this resume block ID", ref);
    }
  }
  const [user, setUser] = useState(
    dev ? { uid: "dev-demo", name: "Sam Rivera", email: "sam@example.com" } : null,
  );
  const [authenticated, setAuthenticated] = useState(dev);
  const [snapshot, setSnapshot] = useState(null),
    [error, fail] = useState(""),
    [auth, setAuth] = useState(null);
  const identity = useRef({ uid: dev ? "dev-demo" : null });
  const scope = identity.current;
  const owner = scope.uid;
  const state = snapshot?.owner === scope ? snapshot.value : null;
  const [loginError, setLoginError] = useState("");
  const [loginPending, setLoginPending] = useState(false);
  useEffect(() => {
    if (dev) return;
    document.title = "Resume AI · Workspace";
    const config = import.meta.env.VITE_FIREBASE_CONFIG || (import.meta.env.PROD && JSON.stringify(firebaseDefaults));
    if (!config) {
      fail("Firebase configuration is missing.");
      return;
    }
    Promise.all([import("firebase/app"), import("firebase/auth")])
      .then(([app, f]) => {
        const sameOrigin = import.meta.env.VITE_FIREBASE_SAME_ORIGIN_AUTH === "1"
          && window.location.protocol === "https:";
        const service = f.getAuth(app.initializeApp(
          configuredAuth(JSON.parse(config), window, sameOrigin),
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
          setUser(u ? { uid, name: u.displayName, email: u.email } : null);
        });
      })
      .catch((e) => fail(e.message));
  }, []);
  const update = (s, expected) => {
    if (identity.current === expected)
      setSnapshot((before) =>
        identity.current === expected ? advanceWorkspace(before, s, expected) : before,
      );
  };
  async function call(key, args = {}) {
    if (identity.current !== scope) throw Error("Account changed; please try again.");
    const value = key === "grants"
      ? await api("/api/grants")
      : key === "revoke"
        ? await api("/api/grants?id=" + encodeURIComponent(args.id), null, "DELETE")
        : await api("/api/" + key, args);
    if (identity.current !== scope) throw Error("Account changed; please try again.");
    if (value.version) update(value, scope);
    return key === "grants" ? value.grants : value;
  }
  useEffect(() => {
    if (!owner) return;
    let live = true;
    const expected = scope;
    const current = () => live && identity.current === expected;
    const load = async () => {
      try {
        const value = preview
          ? (
              await api("/api/resume_preview", {
                id: query.get("draft"),
                revision: Number(query.get("revision")),
              })
            ).draft
          : consent
            ? await api("/oauth/consent" + location.search)
            : await api("/api/workspace", {});
        if (current()) {
          update(value, expected);
          fail("");
        }
      } catch (e) {
        if (!current()) return;
        // Don't evict visible edits for an offline or interrupted refresh.
        if (e.status === 401 || ["auth/user-token-expired", "auth/user-disabled", "auth/invalid-user-token"].includes(e.code)) {
          identity.current = { uid: null };
          session = null;
          setSnapshot(null);
          setUser(null);
          fail("");
          // Firebase's observer will also report null when sign-out completes.
          Promise.resolve(auth?.logout?.()).catch(() => {});
        } else {
          fail(e.message);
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
        <button onClick={() => location.reload()}>Retry</button>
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
        <button disabled={!auth || loginPending} onClick={auth?.login}>
          {loginPending ? "Connecting…" : "Continue with Google"}
        </button>
        {loginError && <p role="alert">{loginError}</p>}
      </Card>
    );
  if (!state) return <WorkspaceLoading />;
  if (preview)
    return (
      <main className="reader">
        <header>
          <strong>resume.ai</strong>
          Private preview · Revision {state.revision}
          <ResumePdfExport draft={state} />
        </header>
        <Preview draft={state} readonly onCopyBlock={copyBlock} />
        {notice && (
          <span className="reader-notice" role="status">
            {notice}
          </span>
        )}
      </main>
    );
  if (consent) {
    const decide = async (decision) => {
      try {
        location.assign(
          (await api("/oauth/authorize" + location.search, { decision }))
            .redirect_uri,
        );
      } catch (e) {
        fail(e.message);
      }
    };
    return (
      <Card>
        <h1>Connect {state.client_name}?</h1>
        <p>Signed in as {user.email}</p>
        <p>Only approve clients you trust. The client supplied this name.</p>
        <code>{state.redirect_uri}</code>
        <ul>
          {state.scope.split(" ").map((s) => (
            <li key={s}>
              {
                {
                  read: "Read all resumes, history and facts",
                  write: "Create, edit or delete private items",
                  selection: "Read all pending selections and propose changes",
                  publish: "Publish or revoke public links",
                }[s]
              }
            </li>
          ))}
        </ul>
        {error && <p role="alert">{error}</p>}
        <button onClick={() => decide("deny")}>Cancel</button>{" "}
        <button onClick={() => decide("allow")}>Allow access</button>
      </Card>
    );
  }
  return (
    <Suspense fallback={<WorkspaceLoading />}>
      <App key={owner} owner={owner} state={state} call={call} user={user} logout={auth?.logout} />
    </Suspense>
  );
}
createRoot(document.querySelector("#root")).render(
  publicPath ? <PublicResumeReader slug={location.pathname.slice(3)} /> : <Root />,
);
