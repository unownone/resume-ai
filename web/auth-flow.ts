import type { FirebaseOptions } from "firebase/app";

export const isCloudflareResumePreview = (hostname: string) =>
  /^[a-z0-9-]+\.resumes-preview\.ikr\.one$/u.test(hostname);

export async function previewAuthConfig(fetchConfig: typeof fetch = fetch): Promise<FirebaseOptions> {
  const response = await fetchConfig("/api/auth-config", {
    credentials: "same-origin",
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw Error("Preview sign-in configuration is unavailable.");
  const value: unknown = await response.json();
  if (!value || typeof value !== "object") throw Error("Invalid preview sign-in configuration.");
  const { apiKey, appId, authDomain, projectId } = value as Record<string, unknown>;
  if (projectId !== "jobos-staging" || authDomain !== "jobos-staging.firebaseapp.com"
    || typeof apiKey !== "string" || !apiKey || typeof appId !== "string" || !appId) {
    throw Error("Preview sign-in must use staging Firebase.");
  }
  return { apiKey, appId, authDomain, projectId };
}

type BrowserLocation = Pick<Location, "protocol" | "host">;
type RedirectStorage = Pick<Storage, "setItem" | "getItem" | "removeItem">;
type SignInBrowser = {
  location: BrowserLocation;
  sessionStorage: RedirectStorage;
  navigator?: {
    userAgent?: string;
    userAgentData?: { mobile?: boolean };
  };
  matchMedia?: (query: string) => Pick<MediaQueryList, "matches">;
};
type SignInSDK<Service, Provider, Popup, Redirect, Result> = {
  GoogleAuthProvider: new () => Provider;
  signInWithPopup: (service: Service, provider: Provider) => Promise<Popup>;
  signInWithRedirect: (service: Service, provider: Provider) => Promise<Redirect>;
  getRedirectResult: (service: Service) => Promise<Result>;
};
function errorField(error: unknown, key: "code" | "name"): string | undefined {
  if (typeof error !== "object" || error === null || !(key in error)) return;
  const value = (error as Partial<Record<typeof key, unknown>>)[key];
  return typeof value === "string" ? value : undefined;
}

const recoverablePopupErrors = new Set([
  "auth/popup-blocked",
  "auth/operation-not-supported-in-this-environment",
  "auth/web-storage-unsupported",
]);

export function configuredAuth<Config extends { authDomain?: string }>(raw: Config, browser: Pick<SignInBrowser, "location">, sameOrigin: boolean): Config {
  return sameOrigin && browser.location.protocol === "https:"
    ? { ...raw, authDomain: browser.location.host }
    : raw;
}

export function canKeepRedirectState(browser: Pick<SignInBrowser, "sessionStorage">) {
  try {
    const storage = browser.sessionStorage;
    const key = "__resume_ai_auth_storage_probe__";
    storage.setItem(key, "1");
    const works = storage.getItem(key) === "1";
    storage.removeItem(key);
    return works;
  } catch {
    return false;
  }
}

function mobileBrowser(browser: SignInBrowser) {
  const navigator = browser.navigator;
  return Boolean(
    navigator?.userAgentData?.mobile ||
    /iPhone|iPad|iPod|Android/i.test(browser.navigator?.userAgent || "") ||
    browser.matchMedia?.("(pointer: coarse)").matches
  );
}

export function googleSignIn<Service, Provider, Popup, Redirect, Result>(
  sdk: SignInSDK<Service, Provider, Popup, Redirect, Result>,
  service: Service,
  browser: SignInBrowser,
  sameOrigin: boolean,
) {
  return {
    async login() {
      const provider = new sdk.GoogleAuthProvider();
      const canRedirect = sameOrigin && canKeepRedirectState(browser);
      if (canRedirect && mobileBrowser(browser)) {
        return sdk.signInWithRedirect(service, provider);
      }
      // Stay in the user gesture for the desktop popup. Do not send users to a
      // broken redirect, or override a popup they manually dismissed.
      try {
        return await sdk.signInWithPopup(service, provider);
      } catch (error) {
        if (!canRedirect || !recoverablePopupErrors.has(errorField(error, "code") ?? "")) {
          throw error;
        }
        return sdk.signInWithRedirect(service, provider);
      }
    },
    completeRedirect() {
      return sameOrigin && canKeepRedirectState(browser)
        ? sdk.getRedirectResult(service)
        : Promise.resolve(null);
    },
  };
}

export function loginErrorMessage(error: unknown) {
  const code = errorField(error, "code");
  if (code === "auth/popup-closed-by-user") {
    return "";
  }
  if (recoverablePopupErrors.has(code ?? "") || errorField(error, "name") === "SecurityError") {
    return "This browser couldn’t open or store the sign-in session. Open resume.ai in a normal Safari or Chrome tab and try again.";
  }
  if (code === "auth/network-request-failed") {
    return "Couldn’t reach Google sign-in. Check your connection and try again.";
  }
  return "Google sign-in didn’t finish. Try again.";
}
