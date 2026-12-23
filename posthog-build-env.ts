import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const POSTHOG_ENV_KEYS = ["VITE_POSTHOG_KEY", "VITE_POSTHOG_HOST"] as const;

type PosthogEnvKey = (typeof POSTHOG_ENV_KEYS)[number];

/** Strip JSONC comments and trailing commas without touching string contents. */
export function parseJsonc(text: string): unknown {
  let stripped = "";
  let i = 0;
  let inString = false;
  while (i < text.length) {
    const current = text[i] ?? "";
    const next = text[i + 1] ?? "";
    if (inString) {
      stripped += current;
      if (current === "\\") {
        stripped += next;
        i += 2;
        continue;
      }
      if (current === "\"") inString = false;
      i += 1;
      continue;
    }
    if (current === "\"") {
      inString = true;
      stripped += current;
      i += 1;
      continue;
    }
    if (current === "/" && next === "/") {
      i += 2;
      while (i < text.length && text[i] !== "\n") i += 1;
      continue;
    }
    if (current === "/" && next === "*") {
      i += 2;
      while (i < text.length && !(text[i] === "*" && text[i + 1] === "/")) i += 1;
      i += 2;
      continue;
    }
    if (current === ",") {
      let j = i + 1;
      while (j < text.length && /\s/u.test(text[j] ?? "")) j += 1;
      if (text[j] === "}" || text[j] === "]") {
        i += 1;
        continue;
      }
    }
    stripped += current;
    i += 1;
  }
  return JSON.parse(stripped);
}

function stringVars(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const vars: Record<string, string> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry === "string") vars[key] = entry;
  }
  return vars;
}

function parseTomlVars(text: string): Record<string, string> {
  const vars: Record<string, string> = {};
  let inVars = false;
  for (const rawLine of text.split(/\r?\n/u)) {
    const line = rawLine.replace(/#.*$/u, "").trim();
    if (!line) continue;
    if (line.startsWith("[")) {
      inVars = line === "[vars]";
      continue;
    }
    if (!inVars) continue;
    const match = /^([A-Za-z0-9_]+)\s*=\s*"(.*)"\s*$/u.exec(line);
    if (match?.[1] && match[2] !== undefined) vars[match[1]] = match[2];
  }
  return vars;
}

/** Read string `vars` from the Wrangler config that exists in `root`. */
export function readWranglerVars(root: string): Record<string, string> {
  const jsonc = resolve(root, "wrangler.jsonc");
  const json = resolve(root, "wrangler.json");
  const toml = resolve(root, "wrangler.toml");
  if (existsSync(jsonc)) {
    const parsed = parseJsonc(readFileSync(jsonc, "utf8"));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return stringVars((parsed as { vars?: unknown }).vars);
  }
  if (existsSync(json)) {
    const parsed = JSON.parse(readFileSync(json, "utf8")) as { vars?: unknown };
    return stringVars(parsed.vars);
  }
  if (existsSync(toml)) return parseTomlVars(readFileSync(toml, "utf8"));
  return {};
}

function envFileDefines(path: string, name: string): boolean {
  if (!existsSync(path)) return false;
  const pattern = new RegExp(`^\\s*${name}\\s*=`, "mu");
  return pattern.test(readFileSync(path, "utf8"));
}

function dotenvDefines(root: string, mode: string, name: string): boolean {
  return [".env", ".env.local", `.env.${mode}`, `.env.${mode}.local`].some((file) =>
    envFileDefines(resolve(root, file), name),
  );
}

function alreadySet(
  root: string,
  mode: string,
  name: PosthogEnvKey,
  processEnv: NodeJS.ProcessEnv,
): boolean {
  return processEnv[name] !== undefined || dotenvDefines(root, mode, name);
}

/**
 * When a production build has no explicit PostHog client env, copy the public
 * token and host from Wrangler `vars` into Vite `define` replacements.
 */
export function posthogClientDefine(options: {
  root: string;
  mode: string;
  command: string;
  processEnv: NodeJS.ProcessEnv;
}): Record<string, string> {
  if (options.command !== "build") return {};
  const wranglerVars = readWranglerVars(options.root);
  const define: Record<string, string> = {};
  for (const name of POSTHOG_ENV_KEYS) {
    if (alreadySet(options.root, options.mode, name, options.processEnv)) continue;
    const value = wranglerVars[name];
    if (!value) continue;
    define[`import.meta.env.${name}`] = JSON.stringify(value);
  }
  return define;
}
