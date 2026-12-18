# Mobile browser sign-in

The default deployment retains the existing Firebase popup. On WebKit and embedded mobile browsers, popup support varies; a blocked browser-storage operation is surfaced on the sign-in screen without destroying the workspace.

For a same-origin Google sign-in flow (recommended for production):

1. In the Firebase Authentication authorized-domains list, allow the app hostname.
2. In the Google OAuth web client used by Firebase, add the exact app-origin callback URI, e.g. `https://resumes.ikr.one/__/auth/handler`. Keep the existing callback URI while rolling out.
3. Deploy the Worker auth-helper routes and confirm that `/__/auth/iframe`, `/__/auth/handler`, and `/__/firebase/init.json` resolve through Firebase on the app origin, not to the SPA or a redirect. `FIREBASE_PROJECT` must match the Firebase web configuration.
4. Build with `VITE_FIREBASE_SAME_ORIGIN_AUTH=1`. On HTTPS, the Firebase SDK now uses the app hostname as its auth domain. Touch/mobile devices use same-tab redirect when first-party session storage is available; desktop keeps the popup with a same-tab fallback. If first-party storage itself is unavailable, do not redirect into a broken callback; popup is tried and the error remains actionable.
5. With a dedicated test account in staging, verify new-account and returning sign-in in Safari on iOS and desktop Chrome, including a resume deep link and an MCP authorization URL. Verify logout/reload, browser Back, cancelled popup, and storage-disabled behavior. Do not use a personal account for automated coverage.

The Worker proxies only known Firebase helper paths to the configured Firebase project. It does not forward workspace credentials along with helper requests or cache the helper responses. Firebase continues to validate provider results and issue tokens; existing server-side access checks remain unchanged. No production environment setting is changed by this patch. To roll back the frontend workflow, rebuild without the flag; the old popup flow remains available.

Reference: [Firebase redirect best practices](https://firebase.google.com/docs/auth/web/redirect-best-practices).
