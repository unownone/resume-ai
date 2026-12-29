import { publishedTemplates,type VerifiedEntry } from "../packages/templates/published-catalog.ts";
import { historicalReleases,historicalTemplates } from "../packages/templates/historical-catalog.ts";
import type { AssetFetcher } from "./learn-route.ts";
type PublicAsset={mime:string;filename?:string;bytes:number;sha256:string};
export function buildTemplateAssetIndex(current:VerifiedEntry[],historical:VerifiedEntry[]){
 const index=new Map<string,PublicAsset>();
 const put=(url:string,file:PublicAsset)=>{
  const previous=index.get(url);
  if(previous&&(previous.sha256!==file.sha256||previous.bytes!==file.bytes||previous.mime!==file.mime||previous.filename!==file.filename))
   throw Error("Conflicting published template URL: "+url);
  index.set(url,file);
 };
 for(const t of [...current,...historical]){
  for(const p of t.preview)put(p.url,{mime:"image/png",bytes:p.bytes,sha256:p.sha256});
  for(const f of Object.values(t.variants))if(f)put(f.url,f);
 }
 return index;
}
const assetIndex=buildTemplateAssetIndex(publishedTemplates(),historicalReleases.flatMap(r=>historicalTemplates(r.manifest)));
/** No auth, provider, database, per-user persistence or request-time rendering. */
export async function templateDownloadResponse(req:Request,assets:AssetFetcher,index:ReadonlyMap<string,PublicAsset>=assetIndex):Promise<Response|null>{
 const url=new URL(req.url);
 if(!url.pathname.startsWith("/template-assets/"))return null;
 if(req.method!=="GET"&&req.method!=="HEAD")return new Response(null,{status:405,headers:{Allow:"GET, HEAD"}});
 const file=index.get(url.pathname);
 if(!file)return new Response(null,{status:404,headers:{"X-Robots-Tag":"noindex, nofollow"}});
 const response=await assets.fetch(new Request(new URL(url.pathname,url),{method:req.method}));
 if(!response.ok)return new Response(null,{status:404,headers:{"X-Robots-Tag":"noindex, nofollow"}});
 const headers=new Headers(response.headers);
 headers.set("Content-Type",file.mime);
 headers.set("Content-Length",String(file.bytes));
 headers.set("X-Content-Type-Options","nosniff");
 headers.set("Cache-Control","public, max-age=31536000, immutable");
 headers.set("ETag",'"'+file.sha256+'"');
 if(file.filename){headers.set("Content-Disposition",'attachment; filename="'+file.filename+'"');headers.set("X-Robots-Tag","noindex");}
 return new Response(req.method==="HEAD"?null:response.body,{status:200,headers});
}
