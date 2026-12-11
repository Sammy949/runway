// Cookie sessions. The cookie holds a random id; the DB holds only its sha256.

import type { Sql as SQL } from "./db.ts";
import { randomId, sha256 } from "./crypto.ts";

export const COOKIE = "rw_session";
const MAX_AGE_S = 30 * 24 * 3600;

export async function createSession(sql: SQL, teamId: number): Promise<string> {
  const id = randomId();
  await sql`INSERT INTO sessions (id_hash, team_id, expires_at) VALUES (${await sha256(id)}, ${teamId}, now() + interval '30 days')`;
  return cookieHeader(id, MAX_AGE_S);
}

export function clearCookie(): string {
  return cookieHeader("", 0);
}

function cookieHeader(value: string, maxAge: number) {
  return cookie(COOKIE, value, maxAge);
}

/** HttpOnly, SameSite=Lax cookie; Secure everywhere except local dev. */
export function cookie(name: string, value: string, maxAge: number, path = "/"): string {
  const secure = process.env.CONTEXT === "dev" ? "" : "; Secure";
  return `${name}=${value}; Path=${path}; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

export function readCookie(req: Request, name = COOKIE): string | null {
  const raw = req.headers.get("cookie") ?? "";
  for (const part of raw.split(/;\s*/)) {
    const [k, ...v] = part.split("=");
    if (k === name) return v.join("=") || null;
  }
  return null;
}

/** Team id for the request's session, or null. */
export async function sessionTeam(sql: SQL, req: Request): Promise<number | null> {
  const id = readCookie(req);
  if (!id) return null;
  const rows = await sql<{ team_id: string }>`SELECT team_id FROM sessions WHERE id_hash = ${await sha256(id)} AND expires_at > now()`;
  return rows[0] ? Number(rows[0].team_id) : null;
}

export async function deleteSession(sql: SQL, req: Request): Promise<void> {
  const id = readCookie(req);
  if (id) await sql`DELETE FROM sessions WHERE id_hash = ${await sha256(id)}`;
}
