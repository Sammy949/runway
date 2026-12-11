import type { Config } from "@netlify/functions";
import { db } from "../../lib/server/db.ts";
import { oauthConfig } from "../../lib/server/oauth.ts";
import { sessionTeam } from "../../lib/server/session.ts";

// GET -> who is connected and snapshot status (for polling after connect/refresh).
export default async (req: Request) => {
  const sql = db();
  const teamId = await sessionTeam(sql, req);
  const oauth = oauthConfig() !== null;
  if (!teamId) return Response.json({ connected: false, oauth });
  const [t] = await sql`
    SELECT name, plan, snapshot_status, snapshot_error, last_snapshot_at, balance_used, balance_available, balance_total
    FROM teams WHERE id = ${teamId}`;
  return Response.json({ connected: true, oauth, team: t });
};

export const config: Config = { path: "/api/me", method: "GET" };
