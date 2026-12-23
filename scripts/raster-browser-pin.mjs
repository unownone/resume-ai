import {createReadStream,realpathSync,statSync} from "node:fs";
import {createHash} from "node:crypto";
export const rasterChromiumArgs=["--no-sandbox","--force-color-profile=srgb","--disable-background-networking","--disable-component-update","--no-first-run"];
export const sha256File=async path=>{const h=createHash("sha256");for await(const chunk of createReadStream(path))h.update(chunk);return h.digest("hex");};
export async function rasterBrowserIdentity(executable=process.env.CHROME||"/usr/bin/chromium"){
 const path=realpathSync(executable);if(!statSync(path).isFile())throw Error("Chromium executable is not a regular file");
 return {path,sha256:await sha256File(path)};
}
