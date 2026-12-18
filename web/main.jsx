import firebaseDefaults from "./firebase-public.json";
import { configuredAuth, googleSignIn, loginErrorMessage } from "./auth-flow.mjs";
import { blockReference } from "../packages/domain/reference.mjs";
import React, { useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/instrument-sans";
import "@fontsource-variable/source-serif-4";
import "@fontsource-variable/inter";
import App from "./App.jsx";
import Preview from "./Preview.jsx";
import "./auth.css";
const dev = import.meta.env.DEV;
const query = new URLSearchParams(location.search);
const publicPath = location.pathname.startsWith("/r/");
const preview = query.has("revision") && query.has("draft");
const consent = location.pathname === "/authorize";
let session;
async function api(path, body, method = body ? "POST" : "GET") {
  const headers = { "Content-Type": "application/json" };
  if (!publicPath)
    headers.Authorization =
      "Bearer " + (dev ? "dev" : await session.getIdToken());
  const response = await fetch(path, {
    method,
    headers,
    body: body && JSON.stringify(body),
  });
  const value = await response.json();
  if (!response.ok) throw Error(value.error || "Unable to connect");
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
function Root() {
  const [notice, showNotice] = useState("");
  async function copyBlock(id) {
    const ref = blockReference(state, id, publicPath ? "published" : "draft");
    try {
      await navigator.clipboard.writeText(ref);
      showNotice("Block ID copied");
      setTimeout(() => showNotice(""), 2400);
    } catch {
      window.prompt("Copy this resume block ID", ref);
    }
  }
  const [user, setUser] = useState(
    dev ? { name: "Sam Rivera", email: "sam@example.com" } : null,
  );
  const [state, setState] = useState(null),
    [error, fail] = useState(""),
    [auth, setAuth] = useState(null);
  const [loginError, setLoginError] = useState("");
  const [loginPending, setLoginPending] = useState(false);
  useEffect(() => {
    if (dev || publicPath) return;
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
          setState(null);
          setUser(u ? { name: u.displayName, email: u.email } : null);
        });
      })
      .catch((e) => fail(e.message));
  }, []);
  const update = (s) =>
    setState((prev) => (!prev || s.version > prev.version ? s : prev));
  async function call(key, args = {}) {
    if (key === "grants") return (await api("/api/grants")).grants;
    if (key === "revoke")
      return api(
        "/api/grants?id=" + encodeURIComponent(args.id),
        null,
        "DELETE",
      );
    const value = await api("/api/" + key, args);
    if (value.version) update(value);
    return value;
  }
  useEffect(() => {
    if (!user && !publicPath) return;
    let live = true;
    const load = async () => {
      try {
        const value = publicPath
          ? await api("/api/public/" + location.pathname.slice(3))
          : preview
            ? (
                await api("/api/resume_preview", {
                  id: query.get("draft"),
                  revision: Number(query.get("revision")),
                })
              ).draft
            : consent
              ? await api("/oauth/consent" + location.search)
              : await api("/api/workspace", {});
        if (live) {
          update(value);
          fail("");
        }
      } catch (e) {
        if (live) fail(e.message);
      }
    };
    load();
    const interval =
      !publicPath &&
      !preview &&
      !consent &&
      setInterval(() => {
        if (!document.hidden) load();
      }, 2500);
    return () => {
      live = false;
      clearInterval(interval);
    };
  }, [user]);
  if (error && !state)
    return (
      <Card>
        <h1>Unable to open</h1>
        <p>{error}</p>
        <button onClick={() => location.reload()}>Retry</button>
      </Card>
    );
  if (!user && !publicPath)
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
  if (!state) return <Card>Opening workspace…</Card>;
  if (publicPath || preview)
    return (
      <main className="reader">
        <header>
          <strong>resume.ai</strong>
          {preview ? "Private preview · " : ""}Revision {state.revision}
          <button onClick={() => window.print()}>Export PDF</button>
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
  return <App state={state} call={call} user={user} logout={auth?.logout} />;
}
createRoot(document.querySelector("#root")).render(<Root />);
