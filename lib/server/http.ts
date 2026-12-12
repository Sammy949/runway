import { internalSignature } from "./crypto.ts";
import type { Sql } from "./db.ts";

// Default function URL: the dev server ignores custom paths on background functions (8 Dec, CLI 27.23.1).
export const SNAPSHOT_PATH = "/.netlify/functions/snapshot-run";

export const err = (status: number, message: string, extra: Record<string, unknown> = {}) => Response.json({ error: message, ...extra }, { status });

/** Mark the team queued and hand off to the background snapshot function on the same deploy. */
export async function queueSnapshot(sql: Sql, teamId: number, origin: string): Promise<void> {
  await sql`UPDATE teams SET snapshot_status = 'queued', snapshot_started_at = now(), snapshot_error = NULL WHERE id = ${teamId}`;
  const res = await fetch(origin + SNAPSHOT_PATH, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-runway-sig": await internalSignature(teamId) },
    body: JSON.stringify({ teamId }),
  });
  if (!res.ok && res.status !== 202) {
    await sql`UPDATE teams SET snapshot_status = 'error', snapshot_error = ${`could not start snapshot (${res.status})`} WHERE id = ${teamId}`;
  }
}
