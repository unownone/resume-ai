import React from "react";
import { pdf } from "@react-pdf/renderer";
import type { ResumeDesign, ResumeNode } from "../../packages/domain/types.ts";
import type { PrintPage } from "../../web/print-geometry.ts";
import { ResumePdfDocument, resumePdfBlob } from "../../web/resume-pdf.tsx";

async function base64(blob:Blob) {
 const bytes=new Uint8Array(await blob.arrayBuffer());
 let binary="";
 for(let i=0;i<bytes.length;i+=4096)binary+=String.fromCharCode(...bytes.subarray(i,i+4096));
 return btoa(binary);
}
export async function renderAnchored(pages:PrintPage[],design:ResumeDesign) {
 const draft={name:"Fictional positioned proof",children:[],design};
 return base64(await pdf(React.createElement(ResumePdfDocument,{draft,pages})).toBlob());
}
export async function renderFlowing(children:ResumeNode[],design:ResumeDesign) {
 return base64(await resumePdfBlob({children,design,name:"Fictional edited fallback"}));
}
