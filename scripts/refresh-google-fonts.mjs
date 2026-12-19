import { readFile, writeFile } from "node:fs/promises";
const origin = "https://fonts.google.com/metadata/fonts";
const content = process.argv[2]
  ? await readFile(process.argv[2], "utf8")
  : await (async () => {
    const response = await fetch(origin, { signal: AbortSignal.timeout(30_000), redirect: "error" });
    if (!response.ok) throw new Error("Google Fonts catalog returned " + response.status);
    return response.text();
  })();
const raw = JSON.parse(content.replace(/^\)\]\}'\s*/u, ""));
const entries = raw.familyMetadataList.map(({ family, fonts, colorCapabilities }) => {
  if (!/^[\p{L}\p{N}][\p{L}\p{N} .-]{0,100}$/u.test(family))
    throw new Error("Unexpected Google Fonts family name: " + family);
  const styles = Object.keys(fonts).filter((key) => /^[1-9]00i?$/u.test(key)).sort();
  if (!styles.length) throw new Error("No compatible face metadata for " + family);
  return [family, styles, Boolean(colorCapabilities?.length)];
}).sort(([a], [b]) => a.localeCompare(b, "en"));
if (entries.length < 1000 || new Set(entries.map(([family]) => family)).size !== entries.length)
  throw new Error("Unexpectedly sparse or duplicate font catalog");
const json = '[\n' + entries.map((entry) => JSON.stringify(entry)).join(',\n') + '\n]\n';
await writeFile(new URL("../packages/fonts/google-fonts.json", import.meta.url), json);
console.log("Saved " + entries.length + " Google Fonts families");
