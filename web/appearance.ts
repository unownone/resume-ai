import type { Scheme } from "@unownone/destiny";

/** Paper is the sole workspace scheme; saved light/dark/density and authored
 * resume design remain independent. Existing alternate-scheme preferences
 * are no longer used by standalone workspace sign-in either. */
export function preferredScheme(): Scheme {
  return "paper";
}
