import { useEffect, useState } from "react";
import { z } from "zod";
const schema=z.strictObject({account:z.boolean()});
export type ReviewCapability=boolean|null;
export function useReviewCapability(open:boolean):ReviewCapability {
 const [state,setState]=useState<boolean|null>(null);
 useEffect(()=>{
   setState(null);
   if(!open)return;
   const controller=new AbortController();
   void (async()=>{
     let available=false;
     try {
       const res=await fetch("/api/reviews/capability",{method:"GET",credentials:"omit",redirect:"error",mode:"same-origin",cache:"no-store",signal:controller.signal});
       if(res.ok){const checked=schema.parse(await res.json());available=checked.account;}
     }catch{/* Unknown availability is unavailable, never a speculative quote. */}
     if(!controller.signal.aborted)setState(available);
   })();
   return()=>controller.abort();
 },[open]);
 return open?state:null;
}
