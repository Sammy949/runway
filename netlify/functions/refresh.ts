import type { Config } from "@netlify/functions";
import { db } from "../../lib/server/db.ts";
import { err, queueSnapshot } from "../../lib/server/http.ts";
import { sessionTeam } from "../../lib/server/session.ts";
import { refreshDecision, type SnapshotRow } from "../../lib/server/read-state.ts";

// POST -> queue a snapshot now. One per 5 minutes; a first read that never finished can be retried at once.
export default async (req: Request) => {
  const sql = db();
  const teamId = await sessionTeam(sql, req);
  if (!teamId) return err(401, "Not connected.");
  const [t] = await sql<SnapshotRow>`
    SELECT snapshot_status, snapshot_started_at, snapshot_error, last_snapshot_at FROM teams WHERE id = ${teamId}`;
  const d = refreshDecision(t);
  if (d.action === "busy") return Response.json({ ok: true, status: t.snapshot_status });
  if (d.action === "recent") return Response.json({ ok: true, status: "recent", message: "Refreshed a few minutes ago. Netlify's numbers don't move faster than that." });
  await queueSnapshot(sql, teamId, new URL(req.url).origin);
  return Response.json({ ok: true, status: "queued" });
};

export const config: Config = { path: "/api/refresh", method: "POST" };
