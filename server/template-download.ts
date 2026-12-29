import { publishedTemplates } from "../packages/templates/published-catalog.ts";
import type { AssetFetcher } from "./learn-route.ts";
type PublicAsset={mime:string;filename?:string;bytes:number;sha256:string};
const assetIndex=new Map<string,PublicAsset>();
for(const t of publishedTemplates()){
  for(const p of t.preview)assetIndex.set(p.url,{mime:"image/png",bytes:p.bytes,sha256:p.sha256});
  for(const f of Object.values(t.variants))if(f)assetIndex.set(f.url,f);
}
/** No auth, provider, database, per-user persistence or request-time rendering. */
export async function templateDownloadResponse(req:Request,assets:AssetFetcher):Promise<Response|null>{
 const url=new URL(req.url);
 if(!url.pathname.startsWith("/template-assets/"))return null;
 if(req.method!=="GET"&&req.method!=="HEAD")return new Response(null,{status:405,headers:{Allow:"GET, HEAD"}});
 const file=assetIndex.get(url.pathname);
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
