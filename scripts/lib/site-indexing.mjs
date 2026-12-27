// Mirrors unownone/portfolio/site-indexing.mjs so preview builds never get indexed.
export function shouldNoindex(env = process.env) {
  if (env.SITE_NOINDEX === "1") return true;
  if (env.WORKERS_CI === "1" || env.WORKERS_CI_BRANCH !== undefined) {
    const productionBranch = env.SITE_PRODUCTION_BRANCH || "main";
    return env.WORKERS_CI_BRANCH !== productionBranch;
  }
  return false;
}

export const noindexHeaders = "/*\n  X-Robots-Tag: noindex, nofollow\n";
