import type { WorkerDatabase } from "./contracts.ts";
import { reapExpiredReservations } from "./review-ledger.ts";

export interface GuestTrial {
  principalKind: "guest";
  principalId: string;
  guestTrialKey: string;
}
const cookieName = "__Host-resume-review-trial";
const dayMs = 86_400_000;
const random = () => Array.from(crypto.getRandomValues(new Uint8Array(32)), b => b.toString(16).padStart(2, "0")).join("");
const hash = async (value: string) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))), b => b.toString(16).padStart(2, "0")).join("");
const guest = (tokenDigest: string): GuestTrial => ({ principalKind: "guest", principalId: tokenDigest, guestTrialKey: tokenDigest });

// Daily per-network issuance, IPv6 /64 to prevent address rotation inside a
// subnet. Shared NAT may cause false positives; no unauthenticated mechanism
// proves one unique human. Global free-only provider cap remains separate.
function networkOf(ip: string): string {
  const mapped = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
  if (mapped) ip = mapped[1];
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) {
    const bytes = ip.split(".").map(Number);
    if (bytes.every(n => n >= 0 && n <= 255)) return "v4:" + bytes.join(".");
  }
  if (!/^[a-f0-9:]{2,39}$/i.test(ip) || !ip.includes(":")) throw Error("GUEST_UNAVAILABLE");
  try {
    const canonical = new URL("http://[" + ip + "]/").hostname.slice(1, -1);
    const halves = canonical.split("::");
    if (halves.length > 2) throw Error();
    const left = halves[0] ? halves[0].split(":") : [];
    const right = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
    const octets = halves.length === 2
      ? [...left, ...Array(8 - left.length - right.length).fill("0"), ...right] : left;
    if (octets.length !== 8) throw Error();
    const words = octets.map(word => parseInt(word,16));
    if (words.slice(0,5).every(word=>word===0) && words[5]===65535)
      return "v4:"+[words[6]>>8,words[6]&255,words[7]>>8,words[7]&255].join(".");
    return "v6:" + words.slice(0, 4).map(word=>word.toString(16)).join(":");
  } catch { throw Error("GUEST_UNAVAILABLE"); }
}

export async function readGuestTrial(db: WorkerDatabase, req: Request, now = Date.now()) {
  const cookies = (req.headers.get("cookie") ?? "").split(";").map(c => c.trim()).filter(c => c.startsWith(cookieName + "="));
  if (cookies.length !== 1) return null;
  const token = cookies[0].slice(cookieName.length + 1);
  if (!/^[a-f0-9]{64}$/.test(token)) return null;
  const tokenDigest = await hash(token);
  const row = await db.prepare("SELECT expires_at FROM review_guest_sessions WHERE token_digest=? AND expires_at>?").bind(tokenDigest, now).first<{expires_at:number}>();
  return row ? { ...guest(tokenDigest), expiresAt: row.expires_at } : null;
}

// Raw token leaves this service only as Secure/HttpOnly/SameSite cookie,
// never a JSON value. Raw IP lives only in memory. A daily random salt,
// also deleted after its short lifetime, makes network digest day-specific.
export async function issueGuestTrial(db: WorkerDatabase, req: Request, trustedIp: string, now = Date.now()) {
  const prior = await readGuestTrial(db, req, now);
  if (prior) return { trial: prior, cookie: null };
  const network = networkOf(trustedIp);
  const day = new Date(now).toISOString().slice(0,10);
  const nextDay = Math.floor(now/dayMs)*dayMs + dayMs;
  await reapGuestPrivacy(db, now);
  await db.prepare("INSERT INTO review_guest_salts(day,salt,expires_at) VALUES(?,?,?) ON CONFLICT(day) DO NOTHING")
    .bind(day, random(), nextDay).run();
  const salt = await db.prepare("SELECT salt FROM review_guest_salts WHERE day=?").bind(day).first<{salt:string}>();
  if (!salt) throw Error("GUEST_UNAVAILABLE");
  const networkDigest = await hash(salt.salt + ":" + network);
  const token = random(), tokenDigest = await hash(token), expiresAt = now+30*dayMs;
  try {
    await db.batch([
      db.prepare("INSERT INTO review_guest_networks(day,network_digest,expires_at) VALUES(?,?,?)").bind(day, networkDigest, nextDay),
      db.prepare("INSERT INTO review_guest_sessions(token_digest,created_at,expires_at) VALUES(?,?,?)").bind(tokenDigest, now, expiresAt),
    ]);
  } catch {
    const duplicate = await db.prepare("SELECT 1 n FROM review_guest_networks WHERE day=? AND network_digest=?").bind(day,networkDigest).first();
    if (duplicate) throw Error("GUEST_TRIAL_RATE_LIMIT");
    throw Error("GUEST_UNAVAILABLE");
  }
  return {trial:{...guest(tokenDigest),expiresAt},
    cookie: cookieName+"="+token+"; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age="+30*86400};
}

// Bounded opportunistic privacy cleanup. Never remove the accounting
// tombstone or grant (which would permit a second free trial). No guest
// result should survive 24h; scheduling cleanup remains an activation gate.
export async function reapGuestPrivacy(db: WorkerDatabase, now = Date.now()) {
  const reaped=await reapExpiredReservations(db, now);
  const changes=await db.batch([
    db.prepare(`DELETE FROM review_results WHERE job_id IN
      (SELECT r.job_id FROM review_results r JOIN review_jobs j ON j.id=r.job_id
       WHERE j.principal_kind='guest' AND r.created_at<=? LIMIT 25)`).bind(now-dayMs),
    db.prepare("DELETE FROM review_guest_sessions WHERE token_digest IN (SELECT token_digest FROM review_guest_sessions WHERE expires_at<=? LIMIT 25)").bind(now),
    db.prepare("DELETE FROM review_guest_networks WHERE (day,network_digest) IN (SELECT day,network_digest FROM review_guest_networks WHERE expires_at<=? LIMIT 100)").bind(now),
    db.prepare("DELETE FROM review_guest_salts WHERE day IN (SELECT day FROM review_guest_salts WHERE expires_at<=? LIMIT 100)").bind(now),
  ]);
  return {reaped,guestResultsRemoved:Array.isArray(changes)?Number(changes[0]?.meta?.changes??0):null};
}
