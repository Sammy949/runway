import type { Config } from "@netlify/functions";
import { db } from "../../lib/server/db.ts";
import { err } from "../../lib/server/http.ts";
import { sessionTeam } from "../../lib/server/session.ts";
import { demoReport } from "../../lib/report/demo.ts";
import { loadReport } from "../../lib/report/load.ts";
import { makePlan, storedPlan, MAX_CALLS_A_DAY } from "../../lib/server/plans.ts";

// GET  /api/plan[?sample=1]  -> today's plan if one was made (never calls the model)
// POST /api/plan[?sample=1]  -> make today's plan; body {again:true} asks the model for a new one (teams only)
export default async (req: Request) => {
  const sql = db();
  const sample = new URL(req.url).searchParams.get("sample") === "1";
  let teamId: number | null = null;
  if (!sample) {
    teamId = await sessionTeam(sql, req);
    if (!teamId) return err(401, "Not connected.");
  }
  const report = sample ? demoReport() : await loadReport(sql, teamId!);
  if (!report) return err(409, "No data yet.");
  const headers = { "Cache-Control": "private, no-store" };

  if (req.method === "GET") return Response.json({ plan: await storedPlan(sql, teamId, report) }, { headers });

  const body = (await req.json().catch(() => ({}))) as { again?: boolean };
  const out = await makePlan(sql, teamId, report, !sample && body.again === true);
  if ("error" in out) {
    if (out.error === "limit") return err(429, `Runway asks for at most ${MAX_CALLS_A_DAY} plans a day. Try again tomorrow.`);
    if (out.error === "ai_off") return err(503, "AI is turned off on this deploy.");
    return err(409, "You're on course for the reset. There's nothing to plan.");
  }
  return Response.json({ plan: out.view }, { headers });
};

export const config: Config = { path: "/api/plan", method: ["GET", "POST"] };
