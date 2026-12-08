import type { Config } from "@netlify/functions";
import { db } from "../../lib/server/db.ts";
import { err } from "../../lib/server/http.ts";
import { clearCookie, sessionTeam } from "../../lib/server/session.ts";

// POST -> deletes the team, its token and every stored row (ON DELETE CASCADE), and ends the session.
export default async (req: Request) => {
  const sql = db();
  const teamId = await sessionTeam(sql, req);
  if (!teamId) return err(401, "Not connected.");
  await sql`DELETE FROM teams WHERE id = ${teamId} AND is_demo = false`;
  return Response.json({ ok: true, deleted: true }, { headers: { "Set-Cookie": clearCookie() } });
};

export const config: Config = { path: "/api/disconnect", method: "POST" };
