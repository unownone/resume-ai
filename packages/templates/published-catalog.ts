import manifest from "../../content/templates/verified.json" with { type:"json" };
import { publicTemplateCandidates, type PublicTemplateCandidate } from "./public-catalog.ts";
export const publicFormats = ["pdf","docx","tex","zip","zip-fonts","zip-assets","zip-fonts-assets"] as const;
export type PublicFormat=typeof publicFormats[number];
export type VerifiedArtifact = {
  url:string;sha256:string;bytes:number;mime:string;pageCount:number;
  visual:{live:number;printed:number};
  filename:string;
};
export type VerifiedEntry = { candidateSha256:string; preview:readonly {url:string;sha256:string;bytes:number;width:number;height:number}[]; variants:Partial<Record<PublicFormat,VerifiedArtifact>> };
export type PublishedTemplate=PublicTemplateCandidate & VerifiedEntry;
type Manifest={schemaVersion:number;entries:Record<string,VerifiedEntry>};
export const templateManifest=manifest as Manifest;
const digest=/^[0-9a-f]{64}$/u;
const safePath = /^\/template-assets\/[a-z0-9-]+\/[a-f0-9]{64}-[a-z0-9-.]+$/u;
const safeName=/^[a-z0-9-]+\.(?:pdf|docx|tex|zip)$/u;
export function verifiedArtifactSafe(a:VerifiedArtifact,format:PublicFormat):boolean{
  const ext=format.startsWith("zip")?"zip":format;
  const mime=ext==="pdf"?"application/pdf":ext==="docx"?"application/vnd.openxmlformats-officedocument.wordprocessingml.document":ext==="tex"?"application/x-tex":"application/zip";
  return !!a && safePath.test(a.url) && digest.test(a.sha256) && a.url.split("/").at(-1)?.startsWith(a.sha256+"-")===true
    &&safeName.test(a.filename)&&a.filename.endsWith("."+ext)&&a.url.endsWith("."+ext)
    &&a.mime===mime&&Number.isInteger(a.bytes)&&a.bytes>0&&a.bytes<=20_000_000
    &&Number.isInteger(a.pageCount)&&a.pageCount>0
    &&Number.isFinite(a.visual?.live)&&a.visual.live>=0&&a.visual.live<10
    &&Number.isFinite(a.visual?.printed)&&a.visual.printed>=0&&a.visual.printed<10;
}
export function publishedTemplates(source:Manifest=templateManifest):PublishedTemplate[]{
  if(source.schemaVersion!==1)return [];
  return publicTemplateCandidates.flatMap(c=>{
    const e=source.entries[c.slug];
    if(!e||!digest.test(e.candidateSha256)||!Array.isArray(e.preview)||!e.preview.length)return [];
    if(c.expectedPages!==undefined&&e.preview.length!==c.expectedPages)return [];
    if(!e.preview.every(p=>safePath.test(p.url)&&p.url.split("/").at(-1)?.startsWith(p.sha256+"-")&&p.url.endsWith(".png")&&digest.test(p.sha256)&&p.bytes>0&&p.bytes<=5_000_000&&p.width>0&&p.height>0))return [];
    const variants=Object.fromEntries(publicFormats.flatMap(f=>{
      const a=e.variants[f];return a&&verifiedArtifactSafe(a,f)&&a.pageCount===e.preview.length?[[f,a]]:[];
    }));
    // Public details need a verified PDF and exact preview; never expose an empty catalog entry.
    if(!variants.pdf)return [];
    return [{...c,candidateSha256:e.candidateSha256,preview:e.preview,variants}];
  });
}
export function publishedTemplate(slug:string|undefined){return publishedTemplates().find(t=>t.slug===slug);}
