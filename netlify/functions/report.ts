import type { Config } from "@netlify/functions";
import { db } from "../../lib/server/db.ts";
import { err } from "../../lib/server/http.ts";
import { sessionTeam } from "../../lib/server/session.ts";
import { demoReport } from "../../lib/report/demo.ts";
import { loadReport } from "../../lib/report/load.ts";

// GET /api/report          -> the connected team's report (session cookie)
// GET /api/report?sample=1 -> the sample team, no connection needed
export default async (req: Request) => {
  if (new URL(req.url).searchParams.get("sample") === "1") return Response.json(demoReport());
  const sql = db();
  const teamId = await sessionTeam(sql, req);
  if (!teamId) return err(401, "Not connected.");
  const report = await loadReport(sql, teamId);
  if (!report) return Response.json({ pending: true }, { status: 202 });
  return Response.json(report, { headers: { "Cache-Control": "private, no-store" } });
};

export const config: Config = { path: "/api/report", method: "GET" };
