import { SignJWT } from "jose";
import { z } from "zod";
import type { WorkerEnvironment } from "./contracts.ts";
import { id } from "./resume-contract.ts";

const request = z.strictObject({
  jobosOrigin: z.url(),
  transferId: z.string().regex(/^[A-Za-z0-9_-]{16,128}$/u),
  nonce: z.string().regex(/^[A-Za-z0-9_-]{16,128}$/u),
  draftId: id,
  revisionId: z.number().int().positive(),
  digest: z.string().regex(/^[0-9a-f]{64}$/u),
});

function signingKey(env: WorkerEnvironment) {
  const key = new TextEncoder().encode(env.JOBOS_RESUME_TRANSFER_SECRET ?? "");
  return key.length >= 32 ? key : undefined;
}

export function jobosTransferOrigins(env: WorkerEnvironment, local: boolean) {
  if (!signingKey(env)) return [];
  return (env.JOBOS_RESUME_TRANSFER_ORIGINS ?? "").split(",").map(value => value.trim()).filter(value => {
    try {
      const url = new URL(value);
      return url.origin === value && (url.protocol === "https:" ||
        (local && url.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)));
    } catch {
      return false;
    }
  });
}

export async function jobosTransferReceipt(req: Request, env: WorkerEnvironment, uid: string, local: boolean) {
  const headers = { "Cache-Control": "private, no-store" };
  const origin = new URL(req.url).origin;
  if (req.headers.get("Origin") !== origin) {
    return Response.json({ error: "Invalid origin" }, { status: 403, headers });
  }
  const key = signingKey(env);
  if (!key) return Response.json({ error: "Transfer is unavailable" }, { status: 404, headers });
  const { jobosOrigin, transferId, nonce, draftId, revisionId, digest } = request.parse(await req.json());
  if (!jobosTransferOrigins(env, local).includes(jobosOrigin)) {
    return Response.json({ error: "Transfer destination is unavailable" }, { status: 403, headers });
  }
  const revision = await env.DB.prepare("SELECT 1 FROM revisions WHERE uid=? AND draft=? AND revision=?")
    .bind(uid, draftId, revisionId).first();
  if (!revision) return Response.json({ error: "Revision unavailable" }, { status: 404, headers });
  const issued = Math.floor(Date.now() / 1000);
  const receipt = await new SignJWT({ draftId, revisionId, digest, nonce })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setIssuer(origin)
    .setAudience(jobosOrigin)
    .setSubject(uid)
    .setJti(transferId)
    .setIssuedAt(issued)
    .setExpirationTime(issued + 120)
    .sign(key);
  return Response.json({ receipt }, { headers });
}
