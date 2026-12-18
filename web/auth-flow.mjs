const recoverablePopupErrors = new Set([
  "auth/popup-blocked",
  "auth/operation-not-supported-in-this-environment",
  "auth/web-storage-unsupported",
]);

export function configuredAuth(raw, browser, sameOrigin) {
  return sameOrigin && browser.location.protocol === "https:"
    ? { ...raw, authDomain: browser.location.host }
    : raw;
}

export function canKeepRedirectState(browser) {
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

function mobileBrowser(browser) {
  return Boolean(
    browser.navigator?.userAgentData?.mobile ||
    /iPhone|iPad|iPod|Android/i.test(browser.navigator?.userAgent || "") ||
    browser.matchMedia?.("(pointer: coarse)").matches
  );
}

export function googleSignIn(sdk, service, browser, sameOrigin) {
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
        if (!canRedirect || !recoverablePopupErrors.has(error?.code)) {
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

export function loginErrorMessage(error) {
  if (error?.code === "auth/popup-closed-by-user") {
    return "";
  }
  if (recoverablePopupErrors.has(error?.code) || error?.name === "SecurityError") {
    return "This browser couldn’t open or store the sign-in session. Open resume.ai in a normal Safari or Chrome tab and try again.";
  }
  if (error?.code === "auth/network-request-failed") {
    return "Couldn’t reach Google sign-in. Check your connection and try again.";
  }
  return "Google sign-in didn’t finish. Try again.";
}
