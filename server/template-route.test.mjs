import assert from "node:assert/strict";
import {test} from "node:test";
import {isTemplatePath,templatePageResponse} from "./learn-route.ts";
import {templateDownloadResponse} from "./template-download.ts";
import {siteRoute,workspacePath} from "../web/routes.ts";
test("catalog paths do not shadow the private template manager, existing editor or Learn",()=>{
 assert.equal(isTemplatePath("/templates"),true);
 assert.equal(isTemplatePath("/templates/single/"),true);
 assert.equal(isTemplatePath("/resumes/templates"),false);
 assert.equal(isTemplatePath("/learn/"),false);
 assert.deepEqual(siteRoute(new URL("https://example.test/resumes/templates")),{kind:"workspace",page:"Templates"});
 assert.equal(workspacePath("Templates"),"/resumes/templates");
 assert.deepEqual(siteRoute(new URL("https://example.test/resumes/new?template=single")),{kind:"workspace",page:"Resumes",create:true,template:"single"});
 assert.deepEqual(siteRoute(new URL("https://example.test/resumes/new?sample=product-designer-mid")),{kind:"workspace",page:"Resumes",create:true,sample:"product-designer-mid"});
 assert(!("template" in siteRoute(new URL("https://example.test/resumes/new?template=single&sample=product-designer-mid"))));
});
const assets={fetch:async request=>new URL(request.url).pathname==="/templates/"||new URL(request.url).pathname==="/templates/404/"?new Response("page"):new Response(null,{status:404})};
test("public catalog canonical redirect, GET/HEAD, noindex query variants and real 404",async()=>{
 const redirect=await templatePageResponse(new Request("https://example.test/templates?q=one"),assets);
 assert.equal(redirect.status,308);assert.equal(redirect.headers.get("location"),"https://example.test/templates/?q=one");
 assert.equal((await templatePageResponse(new Request("https://example.test/templates/"),assets)).status,200);
 assert.equal((await templatePageResponse(new Request("https://example.test/templates/?q=one"),assets)).headers.get("X-Robots-Tag"),"noindex, follow");
 const head=await templatePageResponse(new Request("https://example.test/templates/",{method:"HEAD"}),assets);assert.equal(await head.text(),"");
 assert.equal((await templatePageResponse(new Request("https://example.test/templates/",{method:"POST"}),assets)).status,405);
 const missing=await templatePageResponse(new Request("https://example.test/templates/nope/"),assets);assert.equal(missing.status,404);assert.equal(missing.headers.get("X-Robots-Tag"),"noindex, nofollow");
 assert.equal(await templatePageResponse(new Request("https://example.test/resumes/templates"),assets),null);
});
test("public artifact route denies unknown and non-GET files before touching storage",async()=>{
 let calls=0;const fake={fetch:async()=>{calls++;return new Response("oops");}};
 const unknown=await templateDownloadResponse(new Request("https://example.test/template-assets/single/unknown.pdf"),fake);assert.equal(unknown.status,404);
 assert.equal((await templateDownloadResponse(new Request("https://example.test/template-assets/single/unknown.pdf",{method:"POST"}),fake)).status,405);
 assert.equal(calls,0);
});
