import { defineConfig } from "astro/config";
import node from "@astrojs/node";
import react from "@astrojs/react";
import keystatic from "@keystatic/astro";

// Local-only editorial server; production builds never mount Keystatic.
export default defineConfig({
  output: "server",
  adapter: node({ mode: "standalone" }),
  integrations: [react(), keystatic()],
  site: process.env.SITE_URL || "https://resumes.ikr.one",
});
