import "@unownone/destiny/style.css";
import { NativeDialog, Alert, AlertDescription, Button, Card as DestinyCard, Spinner } from "@unownone/destiny";
import { Surface } from "./Surface.tsx";
import firebaseDefaults from "./firebase-public.json";
import { configuredAuth, googleSignIn, isCloudflareResumePreview, loginErrorMessage, previewAuthConfig } from "./auth-flow.ts";
import { blockReference } from "../packages/domain/reference.ts";
import React, { lazy, Suspense, useState, useEffect, useRef, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import type { User } from "firebase/auth";
import type { FirebaseOptions } from "firebase/app";
import { consentData, errorText, failureField, isWorkspace, jsonObject, previewData, requiredString, reviewRequestPolicy, workspaceData } from "./api-contract.ts";
import { workspaceResult } from "./workspace-actions.ts";
import type { WorkspaceAction, WorkspaceArgs, WorkspaceResult } from "./workspace-actions.ts";

import { siteRoute, workspacePath } from "./routes.ts";
import { HOMEPAGE_TITLE, isPublicHomepage } from "../server/seo.ts";
import { guestAccountPayload, guestWorkspace, readGuestHandoff, setGuestHandoff } from "./guest-workspace.ts";
import type { ResumeDraft } from "../packages/domain/types.ts";
import type { WorkspaceCall } from "./workspace-actions.ts";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/instrument-sans";
import "@fontsource-variable/source-serif-4";
import "@fontsource-variable/inter";
import PublicResumeReader from "./PublicResumeReader.tsx";
import ResumePdfExport from "./ResumePdfExport.tsx";
import JobosTransfer from "./JobosTransfer.tsx";
import Preview from "./Preview.tsx";
import "./auth.css";
import "./logo.css";
import Logo from "./Logo.tsx";
import { GateAttribution } from "./Attribution.tsx";
import { preferredScheme } from "./appearance.ts";
import { clearWorkspaceCache, makeWorkspaceRevalidator, readPreference, readWorkspaceCache, writeWorkspaceCache } from "./workspace-state.ts";
import { createWorkspaceInbox, type WorkspaceSnapshot } from "./workspace-redux.ts";
import { captureAnalyticsEvent, identifyAnalyticsUser, initAnalytics, resetAnalyticsUser } from "./analytics.ts";
import { workspaceBootContents } from "./workspace-boot.ts";
// Start the workspace chunk concurrently with Firebase instead of waiting for
// auth/workspace data before requesting the editor bundle. Keep it off reader routes.
const loadApp = () => import("./App.tsx");
const App = lazy(loadApp);
const dev = import.meta.env.DEV && !new URLSearchParams(location.search).has("guest-test");
const route = siteRoute(location);
const operator = import.meta.env.PROD && location.pathname === "/__review-calibration"
  && location.protocol === "https:" && !location.port && isCloudflareResumePreview(location.hostname);
const Calibration = lazy(() => import("./Calibration.tsx"));
if (route.kind === "workspace") void loadApp().catch(() => {});
const firebaseModules = !dev && route.kind !== "public" && route.kind !== "missing"
  ? Promise.all([import("firebase/app"), import("firebase/auth")])
  : null;
const preview = route.kind === "revision";
const consent = route.kind === "authorize";
type Identity = { uid: string | null; generation: number };
type Account = { uid: string; name: string | null; email: string | null };
let session: User | null = null;
async function authOptions(raw: string): Promise<FirebaseOptions> {
  const input: unknown = JSON.parse(raw);
  if (!jsonObject(input)) throw Error("Firebase configuration is invalid.");
  return input as FirebaseOptions;
}
async function api(path: string, body?: Record<string, unknown> | null, method = body ? "POST" : "GET", confirmation?: "CHECK_TRANSPORT_ONLY" | "RUN_SYNTHETIC_PROMO_ONLY", expiresAt?:number): Promise<unknown> {
  const headers = new Headers({ "Content-Type": "application/json" });
  const policy=reviewRequestPolicy(path);
  const account = session;
  if (!dev && !account) {
    throw Object.assign(new Error("Please sign in again."), { status: 401 });
  }
  async function request(force = false) {
    if (!dev && !account) throw Error("Please sign in again.");
    headers.set("Authorization", "Bearer " + (dev ? "dev" : await account?.getIdToken(force)));
    if (!dev && session !== account) throw Error("Account changed; please try again.");
    if (operator && body === null && method === "POST") {
      // Exact operator routes only. No redirect, retry, or JSON fallback.
      const run = path === "/api/__review-calibration/run";
      if (run && confirmation) headers.set("X-Calibration-Confirmation", confirmation);
      if(run && confirmation === "RUN_SYNTHETIC_PROMO_ONLY" && Number.isSafeInteger(expiresAt)) {
        headers.set("X-Calibration-Run-ID","resume-ai-jev-calibration-2026-12-29-v7");
        headers.set("X-Calibration-Expires-At",String(expiresAt));
      }
      try {
        return await fetch(path, { method, headers, redirect: "error", mode: "same-origin" });
      } catch {
        throw Object.assign(new Error("No HTTP response"), { operatorReadFailed: true });
      }
    }
    return fetch(path, { method, headers, ...(policy.review ? {redirect:"error" as const,mode:"same-origin" as const,cache:"no-store" as const}:operator ? { redirect: "error" as const } : {}), body: body && JSON.stringify(body) });
  }
  let response = await request();
  if (!operator && policy.allowAuthRefresh && response.status === 401 && !dev && session === account) {
    // The worker rejects unauthorized requests before the route runs.
    response = await request(true);
  }
  const value: unknown = await response.json().catch(() => undefined);
  if (!response.ok || value === undefined || (operator && response.status !== 200)) {
    const message = jsonObject(value)?.error;
    throw Object.assign(new Error(typeof message === "string" ? message : "Unable to connect"), { status: response.status });
  }
  return value;
}
const reviewTransport: import("./hosted-review-api.ts").ReviewTransport = (action,body) => api("/api/reviews/"+action,body);
function Card({ children }: { children: ReactNode }) {
  return (
    <Surface className="gate">
      <DestinyCard>
        <Logo />
        {children}
        <GateAttribution />
      </DestinyCard>
    </Surface>
  );
}
function GuestSignInDialog({ children, close }: { children: ReactNode; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    const opener = document.activeElement;
    element?.showModal();
    return () => {
      element?.close();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, []);
  const mode = readPreference("resume-theme");
  const dark = mode === "dark" || (mode !== "light" && matchMedia("(prefers-color-scheme: dark)").matches);
  return <NativeDialog ref={dialog} data-scheme={preferredScheme()} className={`destiny guest-signin ${dark ? "dark" : "light"}`} aria-label="Save to account"
    onCancel={(event) => { event.preventDefault(); close(); }}>{children}</NativeDialog>;
}
function WorkspaceLoading() {
  if (route.kind === "workspace") {
    const mode = readPreference("resume-theme");
    const theme = mode === "dark" || mode === "light" ? mode : matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    return <div className="workspace-boot" data-workspace-boot data-client="true" data-theme={theme}
      data-rail={readPreference("resume-sidebar") === "collapsed" ? "collapsed" : "expanded"}
      aria-busy="true" dangerouslySetInnerHTML={{ __html: workspaceBootContents(route.page) }} />;
  }
  return <Surface className="initial-loading" aria-busy="true"><p role="status"><Spinner aria-hidden="true" /> Opening workspace…</p></Surface>;
}
function Root() {
  const [notice, showNotice] = useState("");
  const [carry] = useState(() => route.kind === "workspace" && !dev ? readGuestHandoff() : undefined);
  const [guest] = useState(() => guestWorkspace(carry));
  const [guestData, updateGuestData] = useState(guest.read);
  const [stayGuest, setStayGuest] = useState(Boolean(carry));
  const [saveIntent, setSaveIntent] = useState<ResumeDraft | null | undefined>(carry);
  const [showLogin, setShowLogin] = useState(false);
  const [directSignIn, setDirectSignIn] = useState(false);
  const [transferError, setTransferError] = useState("");
  const attempted = useRef<{ draft: ResumeDraft; uid: string } | null>(null);
  const guestCall: WorkspaceCall = async (key, ...args) => {
    const result = await guest.call(key, ...args);
    if (isWorkspace(result)) {
      setStayGuest(true);
      updateGuestData(result);
    } else if (key === "resume_extract_facts" && result && typeof result === "object" && "workspace" in result && isWorkspace(result.workspace)) {
      setStayGuest(true);
      updateGuestData(result.workspace);
    }
    return result;
  };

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
  const [inbox] = useState(() => createWorkspaceInbox(dev ? "dev-demo" : null));
  const { snapshot: state } = useSyncExternalStore(inbox.subscribe, inbox.getState);
  const [error, fail] = useState(""),
    [auth, setAuth] = useState<{ login: (keepInTab?: boolean) => Promise<void>; logout: () => Promise<void> } | null>(null);
  const identity = useRef<Identity>({ uid: dev ? "dev-demo" : null, generation: 0 });
  const scope = identity.current;
  const owner = scope.uid;
  function switchIdentity(uid: string | null) {
    if (identity.current.uid === uid) return;
    identity.current = { uid, generation: identity.current.generation + 1 };
    inbox.dispatch({ type: "workspace/identity", owner: uid, generation: identity.current.generation });
    fail("");
  }
  const [loginError, setLoginError] = useState("");
  const [loginPending, setLoginPending] = useState(false);
  const signInAttempt = useRef(false);
  useEffect(() => {
    if (dev) return;
    let live = true;
    let unsubscribe: (() => void) | undefined;
    document.title = isPublicHomepage(route) ? HOMEPAGE_TITLE : "Resume AI · Workspace";
    const config = import.meta.env.VITE_FIREBASE_CONFIG || (import.meta.env.PROD && JSON.stringify(firebaseDefaults));
    const cloudflarePreview = isCloudflareResumePreview(window.location.hostname);
    if (!cloudflarePreview && !config) {
      fail("Firebase configuration is missing.");
      setAuthenticated(true);
      return;
    }
    Promise.all([
      (firebaseModules ?? Promise.all([import("firebase/app"), import("firebase/auth")])),
      cloudflarePreview ? previewAuthConfig() : authOptions(String(config)),
    ])
      .then(([[app, f], options]) => {
        if (!live) return;
        const sameOrigin = !cloudflarePreview && import.meta.env.VITE_FIREBASE_SAME_ORIGIN_AUTH === "1"
          && window.location.protocol === "https:";
        const service = f.getAuth(app.initializeApp(
          configuredAuth(options, window, sameOrigin),
        ));
        const flow = googleSignIn(f, service, window, sameOrigin);
        setAuth({
          login: async (keepInTab = false) => {
            setLoginError("");
            setLoginPending(true);
            if (!operator) {
              captureAnalyticsEvent("sign_in_started");
              signInAttempt.current = true;
              try { sessionStorage.setItem("resume-ai:sign-in-attempt", "1"); } catch {}
            }
            try {
              await (keepInTab ? googleSignIn(f, service, window, false) : flow).login();
            } catch (e) {
              if (!operator) {
                signInAttempt.current = false;
                try { sessionStorage.removeItem("resume-ai:sign-in-attempt"); } catch {}
                captureAnalyticsEvent("sign_in_failed");
              }
              setLoginError(loginErrorMessage(e));
            } finally {
              setLoginPending(false);
            }
          },
          logout: () => {
            if (session?.uid) clearWorkspaceCache(session.uid);
            return f.signOut(service);
          },
        });
        // Firebase owns the callback, CSRF checks, and provider credentials.
        flow.completeRedirect().catch((e) => {
          if (!live) return;
          if (!operator) {
            try { sessionStorage.removeItem("resume-ai:sign-in-attempt"); } catch {}
            captureAnalyticsEvent("sign_in_failed");
          }
          setLoginError(loginErrorMessage(e));
        });
        unsubscribe = f.onAuthStateChanged(service, (u) => {
          if (!live) return;
          const previousUid = session?.uid ?? null;
          const nextUid = u?.uid ?? null;
          if (previousUid && previousUid !== nextUid) clearWorkspaceCache(previousUid);
          if(operator && (!nextUid || (previousUid && previousUid!==nextUid))) {
            try {sessionStorage.removeItem("resume-ai:calibration-proof:v7");} catch {}
          }
          session = u;
          if (!operator && u?.uid) {
            identifyAnalyticsUser(u.uid);
            let redirected = false;
            try { redirected = sessionStorage.getItem("resume-ai:sign-in-attempt") === "1"; } catch {}
            if (signInAttempt.current || redirected) {
              signInAttempt.current = false;
              try { sessionStorage.removeItem("resume-ai:sign-in-attempt"); } catch {}
              captureAnalyticsEvent("sign_in_completed");
            }
          } else if (!operator && previousUid) resetAnalyticsUser();
          switchIdentity(nextUid);
          if (!operator && nextUid && !preview && !consent) {
            const cached = readWorkspaceCache(nextUid, workspaceData);
            if (cached) {
              inbox.dispatch({
                type: "workspace/snapshot",
                owner: nextUid,
                generation: identity.current.generation,
                snapshot: { kind: "workspace", value: cached, version: cached.version },
              });
            }
          }
          setUser(u ? { uid: u.uid, name: u.displayName, email: u.email } : null);
          setAuthenticated(true);
        }, (e) => {
          if (!live) return;
          // Don't evict an established workspace for a transient observer error.
          fail(errorText(e));
          setAuthenticated(true);
        });
      })
      .catch((e) => {
        if (live) { fail(errorText(e)); setAuthenticated(true); }
      });
    return () => { live = false; unsubscribe?.(); };
  }, []);
  const update = (snapshot: WorkspaceSnapshot, expected: Identity) => {
    if (identity.current === expected && expected.uid) {
      if (snapshot.kind === "workspace") writeWorkspaceCache(expected.uid, snapshot.value);
      inbox.dispatch({ type: "workspace/snapshot", owner: expected.uid, generation: expected.generation, snapshot });
    }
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
    else if (key === "resume_extract_facts") {
      const ws = jsonObject(value)?.workspace;
      if (isWorkspace(ws)) update({ kind: "workspace", value: ws, version: ws.version }, scope);
    }
    return workspaceResult(key, value);
  }
  useEffect(() => {
    if (operator || !owner) return;
    let live = true;
    const expected = scope;
    const current = () => live && identity.current === expected;
    const load = async () => {
      try {
        let value: WorkspaceSnapshot;
        if (preview) {
          const payload = jsonObject(await api("/api/resume_preview", {
                id: route.draft,
                revision: route.revision,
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
          clearWorkspaceCache(expected.uid);
          session = null;
          switchIdentity(null);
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
  useEffect(() => {
    if (!user || saveIntent !== null) return;
    setShowLogin(false);
    setStayGuest(false);
    setSaveIntent(undefined);
  }, [user, saveIntent]);
  useEffect(() => {
    if (!user || !saveIntent || state?.kind !== "workspace") return;
    if (attempted.current?.draft === saveIntent && attempted.current.uid === user.uid) return;
    attempted.current = { draft: saveIntent, uid: user.uid };
    const folder = state.value.folders[0];
    if (!folder) { setTransferError("Your account has no destination folder."); return; }
    const oldIds = new Set(state.value.drafts.map((draft) => draft.id));
    call("draft_save", guestAccountPayload(saveIntent, folder.id)).then((saved) => {
      const imported = saved.drafts.find((draft) => !oldIds.has(draft.id));
      if (!imported) throw Error("The account response did not include the saved draft.");
      captureAnalyticsEvent("draft_saved_to_account");
      setGuestHandoff(null);
      window.history.replaceState(null, "", workspacePath("Editor", imported.id));
      setSaveIntent(undefined);
      setTransferError("");
      setShowLogin(false);
      setStayGuest(false);
    }).catch((e) => {
      setGuestHandoff(null);
      setTransferError(errorText(e));
      setShowLogin(true);
    });
  }, [user, saveIntent, state]);
  // Keep one stable shell during Firebase's initial account check. Previously we
  // mounted a guest workspace first and replaced it when a session restored.
  if (!authenticated) return <WorkspaceLoading />;
  if (route.kind === "workspace" && !dev && (!user || stayGuest || saveIntent)) {
    function beginSave(draft: ResumeDraft) {
      setDirectSignIn(false);
      setStayGuest(true);
      setSaveIntent(draft);
      setTransferError("");
      setShowLogin(true);
    }
    function signInFromGuest() {
      if (user) {
        setSaveIntent(undefined);
        setStayGuest(false);
        return;
      }
      if (!auth || loginPending) return;
      setDirectSignIn(true);
      setSaveIntent(null);
      setStayGuest(true);
      setShowLogin(false);
      // Start in the original click gesture so Google can open its popup.
      void auth.login();
    }
    function signInToReview(draft: ResumeDraft) {
      // Direct popup in the user gesture, no guest data sent or stored.
      // Keep the editor mounted after authentication; only the subsequent
      // explicit "Save draft to review" transfers its exact current body.
      if (user) {
        if (saveIntent && !transferError) return;
        setDirectSignIn(false);setStayGuest(true);setTransferError("");
        setSaveIntent(draft);setShowLogin(false);
        return;
      }
      if (!auth || loginPending) return;
      setDirectSignIn(true);setSaveIntent(undefined);setStayGuest(true);setShowLogin(false);
      void auth.login(true);
    }
    const transferring = Boolean(user && saveIntent && !transferError);
    const dismiss = () => {
      if (transferring || loginPending) return;
      setGuestHandoff(null);
      setSaveIntent(undefined);
      setShowLogin(false);
    };
    return <Suspense fallback={<WorkspaceLoading />}>

      <App owner={null} state={guestData} call={guestCall}
        user={{ uid: "guest", name: "Guest", email: null }}
        guest={{ save: beginSave, signIn: signInFromGuest, review: signInToReview, reviewSignedIn:!!user, reviewSaving:transferring, signInReady: Boolean(auth || user),
          signInPending: loginPending, signInError: directSignIn ? loginError || error
            : !auth && error ? "Sign-in is unavailable. You can still edit as a guest." : undefined }} />
      {showLogin && <GuestSignInDialog close={dismiss}>
        <section>
          <Logo />
          <h2>Save this draft to your account</h2>
          <p>Your draft stays private. Signing in does not publish it.</p>
          {user && saveIntent && !transferError && <p role="status">Saving your draft…</p>}
          {(transferError || loginError || error) && <Alert variant="destructive"><AlertDescription>{transferError || loginError || error}</AlertDescription></Alert>}
          {!user && <Button disabled={!auth || loginPending} onClick={() => {
            if (!auth) return;
            const canResume = saveIntent ? setGuestHandoff(saveIntent) : true;
            void auth.login(!canResume);
          }}>{loginPending ? "Connecting…" : "Continue with Google"}</Button>}
          <Button variant="outline" disabled={transferring || loginPending} onClick={dismiss}>Keep editing as guest</Button>
          <GateAttribution />
        </section>
      </GuestSignInDialog>}
    </Suspense>;
  }
  if (error && !state)
    return (
      <Card>
        <h1>Unable to open</h1>
        <p>{error}</p>
        <Button variant="default" onClick={() => location.reload()}>Retry</Button>
      </Card>
    );
  if (!user)
    return (
      <Card>
        <h1>Your resume workspace</h1>
        <p>
          Create, fork and tailor your resumes with a connected agent or by
          hand.
        </p>
        <Button variant="default" disabled={!auth || loginPending} onClick={() => void auth?.login()}>
          {loginPending ? "Connecting…" : "Continue with Google"}
        </Button>
        {loginError && <Alert variant="destructive"><AlertDescription>{loginError}</AlertDescription></Alert>}
      </Card>
    );
  if (operator) return <Card><Suspense fallback={<Spinner />}>
    <Calibration key={user.uid} uid={user.uid} diagnose={() => {
      if (session?.uid !== user.uid) throw Error("Account changed");
      return api("/api/__review-calibration/diagnostic", null, "POST");
    }} checkRunTransport={() => {
      if (session?.uid !== user.uid) throw Error("Account changed");
      return api("/api/__review-calibration/run", null, "POST", "CHECK_TRANSPORT_ONLY");
    }} runOnce={expiresAt => {
      if (session?.uid !== user.uid) throw Error("Account changed");
      return api("/api/__review-calibration/run", null, "POST", "RUN_SYNTHETIC_PROMO_ONLY",expiresAt);
    }} />
  </Suspense></Card>;
  if (!state) return <WorkspaceLoading />;
  if (state.kind === "preview")
    return (
      <Surface className="reader">
        <header>
          <Logo />
          Private preview · Revision {state.value.revision}
          <ResumePdfExport draft={state.value} />
          <JobosTransfer key={scope.generation} draft={state.value} api={api} />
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
    <App key={owner} owner={owner} state={state.value} call={call} user={user} logout={auth?.logout} legacyHome={dev} reviewTransport={reviewTransport} syncWarning={error || undefined} />
  </Suspense>;
}
const rootElement = document.querySelector("#root");
if (!rootElement) throw Error("Missing application mount.");
if (!operator) initAnalytics();
createRoot(rootElement).render(route.kind === "public" ? <PublicResumeReader slug={route.slug} revision={route.revision} draftId={route.draftId} />
  : route.kind === "missing" && !operator ? <Card><h1>Page not found</h1><a href="/">Back to dashboard</a></Card> : <Root />);
