import type { Config } from "@netlify/functions";
import { db } from "../../lib/server/db.ts";
import { err } from "../../lib/server/http.ts";
import { sessionTeam } from "../../lib/server/session.ts";
import { readState, type SnapshotRow } from "../../lib/server/read-state.ts";
import { demoReport } from "../../lib/report/demo.ts";
import { loadReport } from "../../lib/report/load.ts";
import { sampleSummary, teamSummary } from "../../lib/server/summaries.ts";

// GET /api/report          -> the connected team's report (session cookie)
// GET /api/report?sample=1 -> the sample team, no connection needed
export default async (req: Request) => {
  const sql = db();
  if (new URL(req.url).searchParams.get("sample") === "1") {
    const report = demoReport();
    report.summary = await sampleSummary(sql, report);
    return Response.json(report);
  }
  const teamId = await sessionTeam(sql, req);
  if (!teamId) return err(401, "Not connected.");
  const [t] = await sql<SnapshotRow>`SELECT snapshot_status, snapshot_started_at, snapshot_error, last_snapshot_at FROM teams WHERE id = ${teamId}`;
  const st = readState(t);
  // 202 until the first full read is done: the balance is saved early, so loadReport alone would show a half-built page.
  if (st.kind !== "ready") return Response.json({ pending: st.kind === "reading", failed: st.kind === "failed", error: st.kind === "failed" ? st.error : null }, { status: 202 });
  const report = await loadReport(sql, teamId);
  if (!report) return Response.json({ pending: true, failed: false, error: null }, { status: 202 });
  report.summary = await teamSummary(sql, teamId, report);
  return Response.json(report, { headers: { "Cache-Control": "private, no-store" } });
};

export const config: Config = { path: "/api/report", method: "GET" };
