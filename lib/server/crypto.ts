// Token encryption at rest (AES-256-GCM) and session/internal-call secrets.
// RUNWAY_TOKEN_KEY: 32 random bytes, base64. Generate with: openssl rand -base64 32

const te = new TextEncoder();
const td = new TextDecoder();

function keyBytes(): Uint8Array {
  const b64 = process.env.RUNWAY_TOKEN_KEY;
  if (!b64) throw new Error("RUNWAY_TOKEN_KEY is not set");
  const raw = Buffer.from(b64, "base64");
  if (raw.length !== 32) throw new Error("RUNWAY_TOKEN_KEY must decode to 32 bytes");
  return new Uint8Array(raw);
}

let aesKey: Promise<CryptoKey> | null = null;
const aes = () => (aesKey ??= crypto.subtle.importKey("raw", keyBytes() as BufferSource, "AES-GCM", false, ["encrypt", "decrypt"]));

/** Returns "v1.<base64 iv>.<base64 ciphertext+tag>". */
export async function encryptToken(plain: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await aes(), te.encode(plain));
  return `v1.${Buffer.from(iv).toString("base64")}.${Buffer.from(ct).toString("base64")}`;
}

export async function decryptToken(enc: string): Promise<string> {
  const [v, ivB64, ctB64] = enc.split(".");
  if (v !== "v1" || !ivB64 || !ctB64) throw new Error("unrecognised token ciphertext");
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: Buffer.from(ivB64, "base64") }, await aes(), Buffer.from(ctB64, "base64"));
  return td.decode(pt);
}

export async function sha256(s: string): Promise<string> {
  return Buffer.from(await crypto.subtle.digest("SHA-256", te.encode(s))).toString("hex");
}

export function randomId(bytes = 32): string {
  return Buffer.from(crypto.getRandomValues(new Uint8Array(bytes))).toString("base64url");
}

/** HMAC over "<purpose>:<id>", keyed by RUNWAY_TOKEN_KEY. */
async function hmac(purpose: string, id: string | number): Promise<string> {
  const k = await crypto.subtle.importKey("raw", keyBytes() as BufferSource, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", k, te.encode(`${purpose}:${id}`));
  return Buffer.from(sig).toString("base64url");
}

/** HMAC proving an internal call (cron or connect -> background snapshot) came from this app. */
export const internalSignature = (teamId: string | number) => hmac("snapshot", teamId);
/** Signs a team's unsubscribe link, so the link works without signing in and can't be forged for another team. */
export const unsubscribeSignature = (teamId: string | number) => hmac("unsubscribe", teamId);

export const verifyInternalSignature = (teamId: string | number, sig: string | null) => verify(internalSignature(teamId), sig);
export const verifyUnsubscribeSignature = (teamId: string | number, sig: string | null) => verify(unsubscribeSignature(teamId), sig);

async function verify(expectedP: Promise<string>, sig: string | null): Promise<boolean> {
  if (!sig) return false;
  const expected = await expectedP;
  if (expected.length !== sig.length) return false;
  let diff = 0;
  for (let i = 0; i < sig.length; i++) diff |= expected.charCodeAt(i) ^ sig.charCodeAt(i);
  return diff === 0;
}
