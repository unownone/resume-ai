import { createRequire } from "node:module";
import react from "@astrojs/react";
import { defineConfig } from "astro/config";
import { loadEnv } from "vite";
import { readWranglerVars } from "./posthog-build-env.ts";

const require = createRequire(import.meta.url);
const astroCookie = require.resolve("cookie", {
  paths: [require.resolve("astro/package.json")],
});

const mode = process.env.NODE_ENV === "development" ? "development" : "production";
const env = { ...loadEnv(mode, process.cwd(), ["VITE_", "PUBLIC_"]), ...process.env };
const wranglerVars = mode === "production" ? readWranglerVars(process.cwd()) : {};

export default defineConfig({
  output: "static",
  integrations: [react()],
  outDir: "./.astro-learn-output",
  trailingSlash: "always",
  site: env.SITE_URL || "https://resumes.ikr.one",
  vite: {
    envPrefix: ["VITE_", "PUBLIC_"],
    resolve: {
      alias: {
        cookie: astroCookie,
      },
    },
    environments: {
      prerender: {
        resolve: {
          noExternal: ["cookie"],
        },
      },
    },
    define: {
      "import.meta.env.VITE_POSTHOG_KEY": JSON.stringify(
        env.VITE_POSTHOG_KEY || env.PUBLIC_POSTHOG_KEY || wranglerVars.VITE_POSTHOG_KEY || ""
      ),
      "import.meta.env.VITE_POSTHOG_HOST": JSON.stringify(
        env.VITE_POSTHOG_HOST || env.PUBLIC_POSTHOG_HOST || wranglerVars.VITE_POSTHOG_HOST || ""
      ),
    },
  },
});
