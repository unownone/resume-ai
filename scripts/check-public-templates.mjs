// Verify public SSG HTML, canonical metadata, editorial uniqueness and exact
// asset manifest links without executing client JavaScript.
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {editorPresetFamilies} from "../packages/templates/editor-presets.ts";
import {existsSync,readFileSync,readdirSync} from "node:fs";
import {join} from "node:path";
import {publishedTemplates} from "../packages/templates/published-catalog.ts";
import {publicTemplateCandidates} from "../packages/templates/public-catalog.ts";
import {templateEditorial,relatedTemplateSlugs} from "../content/templates/editorial.ts";
import {lintProseField} from "./lib/anti-slop.mjs";
import {validateTemplateProof} from "./lib/template-proof.mjs";
import {historicalAssetBytes,exactArtifactBytes} from "./lib/template-history.mjs";
import {shouldNoindex} from "./lib/site-indexing.mjs";
const read=p=>readFileSync(p,"utf8");
const esc=s=>s.replace(/[&<>"']/gu,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);
const templates=publishedTemplates(),index=read("dist/templates/index.html"),sitemap=read("dist/sitemap.xml"),llms=read("dist/llms.txt"),robots=read("dist/robots.txt"),titles=new Set(),descriptions=new Set(),paragraphs=new Set();
assert(templates.length>0,"At least one verified public template is required");
validateTemplateProof(templates,JSON.parse(read("content/templates/validation-proof.json")));
assert(!robots.includes("Disallow: /templates"),"Public template pages must be crawlable");
assert(robots.includes("Disallow: /resumes"),"Private workspace remains disallowed");
assert.match(index, /<h1[^>]*>Templates<\/h1>/u);
assert.match(index, /data-slot="button"[^>]*public-new-resume/u, "SSR header must preserve Destiny Button props");
const families=editorPresetFamilies(templates);
assert.equal(families.length,25);
assert.equal(new Set(families.flatMap(f=>f.variants.map(v=>v.id))).size,127);
for(const f of families) assert.equal(createHash("sha256").update(readFileSync("dist"+f.preview.url)).digest("hex"),f.preview.sha256);
assert(index.includes('href="/resumes/templates"'));
assert(index.includes('href="/learn/"'));
assert(index.includes('rel="canonical" href="https://resumes.ikr.one/templates/"'));
assert(sitemap.includes("<loc>https://resumes.ikr.one/templates/</loc>"));
assert(llms.includes("https://resumes.ikr.one/templates/"));
const known=new Set(templates.map(t=>t.slug));
assert.equal(families.filter(f=>f.verified).length,templates.filter(t=>!t.exampleOf).length);
if(templates.some(t=>t.exampleOf))assert(index.includes("Role examples")&&/richer examples?/u.test(index));
for(const c of publicTemplateCandidates){
 const e=templateEditorial[c.slug];assert(e,"Editorial required for "+c.slug);
 for(const [field,value] of Object.entries(e)){
  for(const text of Array.isArray(value)?value:[value])assert.deepEqual(lintProseField(text,c.slug+"."+field),[]);
 }
 assert(e.title.length<=60&&e.description.length<=155,"Metadata caps: "+c.slug);
 assert(!titles.has(e.title)&&!descriptions.has(e.description),"Duplicated metadata: "+c.slug);titles.add(e.title);descriptions.add(e.description);
 for(const text of [e.when,e.rationale,e.caution,...e.steps]){assert(text.length>=(e.steps.includes(text)?30:80),"Thin content: "+c.slug);assert(!paragraphs.has(text),"Duplicated editorial content: "+c.slug);paragraphs.add(text);}
}
for(const t of templates){
 const e=templateEditorial[t.slug],path="/templates/"+t.slug+"/",canonical="https://resumes.ikr.one"+path;
 const html=read("dist"+path+"index.html");
 assert(html.includes("<title>"+esc(e.title)+"</title>"));
 assert(html.includes('rel="canonical" href="'+canonical+'"'));
 assert(html.includes('name="description" content="'+esc(e.description)+'"'));
 assert(html.includes('property="og:image" content="https://resumes.ikr.one'+t.preview[0].url+'"'));
 assert(html.includes('href="/resumes/new?template='+t.slug+'"'));
 assert(html.includes('href="/learn/write-strong-resume-bullets/"'));
 assert(html.includes("Is this resume template right for you?")&&html.includes("How the layout works")&&html.includes("Make it yours")&&html.includes("What to watch for"));
 assert(html.includes(esc(e.when)),"Editorial content missing from SSG HTML: "+t.slug);
 assert(html.includes("Fictional sample"),"Sample provenance visible: "+t.slug);
 const schemaMatch=html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/u);
 assert(schemaMatch,"Missing structured metadata");
 const graph=JSON.parse(schemaMatch[1])["@graph"];
 const creativeWork=graph.find(n=>n["@type"]==="CreativeWork"&&n.url===canonical&&n.isAccessibleForFree===true);assert(creativeWork);
 if(t.exampleOf){
  assert.equal(t.preview.length,t.expectedPages,"Approved role example page count");
  assert(html.includes("Fictional role example"));
  if(known.has(t.exampleOf)){
   const parent="/templates/"+t.exampleOf+"/";assert(html.includes('href="'+parent+'"'));assert.equal(creativeWork.isBasedOn,"https://resumes.ikr.one"+parent);
  }else{
   assert.equal(t.exampleOf,"executive");assert(html.includes('href="/resumes/new?preset=preset-executive"'));assert(!creativeWork.isBasedOn);
  }
 }
 assert(graph.some(n=>n["@type"]==="BreadcrumbList"));
 assert(sitemap.includes("<loc>"+canonical+"</loc>")&&index.includes('href="'+path+'"'));
 assert(llms.includes("]("+canonical+")"),"Missing verified template in llms.txt: "+t.slug);
 if(shouldNoindex())assert(html.includes('name="robots" content="noindex, nofollow"'));
 for(const slug of relatedTemplateSlugs(t,templates))assert(html.includes('href="/templates/'+slug+'/"'));
 for(const v of Object.values(t.variants))assert(existsSync("dist"+v.url));
 for(const p of t.preview)assert(html.includes(p.url)&&existsSync("dist"+p.url));
 for(const href of html.matchAll(/href="(\/templates\/[^"]+\/?)"/gu)){
  const slug=href[1].split("/").filter(Boolean)[1];if(slug)assert(known.has(slug),"Broken related-template link: "+href[1]);
 }
}
for(const dir of readdirSync("dist/templates",{withFileTypes:true}).filter(d=>d.isDirectory())){
 if(dir.name==="404")continue;
 assert(known.has(dir.name),"Unverified or duplicate detail page emitted: "+dir.name);
}
assert(!sitemap.includes("/templates/404/"));
assert(!sitemap.includes("/resumes/templates"));
assert(read("dist/templates/404/index.html").includes("noindex, nofollow"));
for(const {asset} of historicalAssetBytes()){
 exactArtifactBytes(readFileSync("dist"+asset.url),asset);
 assert(!sitemap.includes(asset.url)&&!llms.includes(asset.url),"Archived downloads must not become canonical pages");
}
console.log("Verified",templates.length,"SSG template pages, unique editorial metadata, strict artifact proofs, exact canonicals and sitemap links");
