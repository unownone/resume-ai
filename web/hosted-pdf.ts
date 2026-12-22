import type { ResumeDraft } from "../packages/domain/types.ts";
import type { PrivatePdfReceipt, WorkspaceCall } from "./workspace-actions.ts";
export async function saveHostedPdf(call: WorkspaceCall, draft: ResumeDraft): Promise<PrivatePdfReceipt> {
  const anchor = { id:draft.id, revision:draft.revision };
  const existing = await call("private_pdf_status", anchor);
  if (existing?.revision === draft.revision) return existing;
  const { resumePdfBlob } = await import("./resume-pdf.tsx");
  const pdf = await resumePdfBlob(draft);
  if (pdf.type !== "application/pdf" || pdf.size > 1_500_000 || (await pdf.slice(0,5).text()) !== "%PDF-")
    throw Error("Could not prepare the hosted PDF (1.5 MB limit).");
  const bytes = new Uint8Array(await pdf.arrayBuffer());
  let binary = "";
  for (let offset=0; offset<bytes.length; offset+=0x4000) binary+=String.fromCharCode(...bytes.subarray(offset,offset+0x4000));
  return call("private_pdf_store", {...anchor,pdfBase64:btoa(binary)});
}
export function hostedPdfPath(receipt: PrivatePdfReceipt) {
  return "/resumes/"+encodeURIComponent(receipt.id)+"/revisions/"+receipt.revision+"?hosted=pdf";
}
export function hostedPdfBlob(base64: string) {
  return new Blob([Uint8Array.from(atob(base64),c=>c.charCodeAt(0))],{type:"application/pdf"});
}
