import { Buffer } from "node:buffer";
import { isRecord } from "./contracts.ts";
import type { ResumeDatabase } from "./contracts.ts";
import { publishedPdfBytes } from "./published-pdf.ts";

export type PrivatePdfReceipt = { id: string; revision: number; bytes: number };
export type PrivatePdfFile = PrivatePdfReceipt & { pdfBase64: string };
const anchor = (input: unknown) => {
  if (!isRecord(input) || typeof input.id !== "string" || !/^[A-Za-z0-9_-]{1,128}$/u.test(input.id) ||
    typeof input.revision !== "number" || !Number.isSafeInteger(input.revision) || input.revision < 1)
    throw Error("Invalid saved revision");
  return {id: input.id, revision:input.revision};
};
type Row = { revision: number; bytes: number; pdf?: Uint8Array | number[] };
export async function privateResumePdf(db: ResumeDatabase, uid: string, key: string, input: unknown): Promise<PrivatePdfReceipt | PrivatePdfFile | null> {
  const {id, revision} = anchor(input);
  const row = async (includeData = false, latest = false) => db.prepare(`
    SELECT a.revision, length(a.pdf) AS bytes ${includeData ? ",a.pdf" : ""}
      FROM private_resume_pdfs a JOIN revisions r
        ON r.uid=a.uid AND r.draft=a.draft AND r.revision=a.revision
      JOIN workspaces w ON w.uid=a.uid AND EXISTS
        (SELECT 1 FROM json_each(w.data,'$.drafts') d WHERE json_extract(d.value,'$.id')=a.draft)
      WHERE a.uid=? AND a.draft=? AND a.revision${latest ? "<=" : "="}? ORDER BY a.revision DESC LIMIT 1
  `).bind(uid,id,revision).first<Row>();
  if (key === "private_pdf_store") {
    if (!isRecord(input) || typeof input.pdfBase64 !== "string") throw Error("A PDF is required");
    const bytes = publishedPdfBytes(input.pdfBase64);
    // Immutable per revision. No overwrite, publication or workspace mutation.
    // INSERT SELECT checks ownership and revision existence atomically.
    await db.prepare(`
      INSERT OR IGNORE INTO private_resume_pdfs(uid,draft,revision,pdf,created_at)
      SELECT r.uid,r.draft,r.revision,?,? FROM revisions r
      JOIN workspaces w ON w.uid=r.uid AND EXISTS
        (SELECT 1 FROM json_each(w.data,'$.drafts') d WHERE json_extract(d.value,'$.id')=r.draft)
      WHERE r.uid=? AND r.draft=? AND r.revision=?
    `).bind(bytes,Date.now(),uid,id,revision).run();
    const stored = await row();
    if (!stored) throw Error("Saved revision unavailable");
    return {id,revision,bytes:stored.bytes};
  }
  if (key !== "private_pdf_status" && key !== "private_pdf_get") throw Error("Unknown private PDF action");
  const stored = await row(key === "private_pdf_get", key === "private_pdf_status");
  if (!stored) return null;
  const receipt = {id,revision:stored.revision,bytes:stored.bytes};
  return key === "private_pdf_get" && stored.pdf ? {...receipt,pdfBase64:Buffer.from(stored.pdf).toString("base64")} : receipt;
}
