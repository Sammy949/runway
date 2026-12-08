import type { Config } from "@netlify/functions";
import { db } from "../../lib/server/db.ts";
import { err, queueSnapshot } from "../../lib/server/http.ts";
import { sessionTeam } from "../../lib/server/session.ts";

const MIN_INTERVAL_MS = 5 * 60_000;

// POST -> queue a snapshot now (rate limited per team).
export default async (req: Request) => {
  const sql = db();
  const teamId = await sessionTeam(sql, req);
  if (!teamId) return err(401, "Not connected.");
  const [t] = await sql<{ snapshot_status: string; snapshot_started_at: string | null }>`
    SELECT snapshot_status, snapshot_started_at FROM teams WHERE id = ${teamId}`;
  const started = t.snapshot_started_at ? Date.parse(t.snapshot_started_at) : 0;
  if ((t.snapshot_status === "running" || t.snapshot_status === "queued") && Date.now() - started < 15 * 60_000) return Response.json({ ok: true, status: t.snapshot_status });
  if (Date.now() - started < MIN_INTERVAL_MS) return err(429, "Refreshed a few minutes ago. Netlify's numbers don't move faster than that.");
  await queueSnapshot(sql, teamId, new URL(req.url).origin);
  return Response.json({ ok: true, status: "queued" });
};

export const config: Config = { path: "/api/refresh", method: "POST" };
