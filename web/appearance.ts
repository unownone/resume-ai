import type { Scheme } from "@unownone/destiny";
import { readPreference } from "./workspace-state.ts";

export function preferredScheme(): Scheme {
  const value = readPreference("destiny-scheme");
  return value === "paper" || value === "orchid" ? value : "grove";
}
