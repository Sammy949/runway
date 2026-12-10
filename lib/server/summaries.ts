// Stores and serves the morning note. The model is only ever called here, from the snapshot (real teams)
// or at most once per changed sample (public sample team). Page views read from the database.

import type { Report } from "../report/build.ts";
import { buildFindings } from "../ai/findings.ts";
import { llmFromEnv, type Llm } from "../ai/llm.ts";
import { inputHash, summarize, type Summary } from "../ai/summary.ts";
import { templateSummary } from "../ai/template.ts";
import type { Sql } from "./db.ts";

export type ReportSummary = { text: string; source: "ai" | "template"; model: string | null };

const today = (now = Date.now()) => new Date(now).toISOString().slice(0, 10);
const fromRow = (r: any): ReportSummary => ({ text: r.text, source: r.validated && r.model !== "template" ? "ai" : "template", model: r.model === "template" ? null : r.model });
const log = (scope: string, s: Summary) => {
  if (s.source === "template") console.warn(`[summary] ${scope}: template (${s.reason})`);
};

/** Called at the end of a successful snapshot. Never throws: a failed note must not fail the snapshot. */
export async function refreshTeamSummary(sql: Sql, teamId: number, report: Report, llm: Llm | null = llmFromEnv()): Promise<void> {
  try {
    const f = buildFindings(report);
    const hash = inputHash(f, llm?.model ?? null);
    const [row] = await sql<any>`SELECT input_hash FROM summaries WHERE team_id = ${teamId} AND day = ${today()}::date`;
    if (row?.input_hash === hash) return;
    const s = await summarize(f, llm);
    log(`team ${teamId}`, s);
    await sql`
      INSERT INTO summaries (team_id, day, model, input_hash, text, validated)
      VALUES (${teamId}, ${today()}::date, ${s.model ?? "template"}, ${hash}, ${s.text}, ${s.source === "ai"})
      ON CONFLICT (team_id, day) DO UPDATE SET model = EXCLUDED.model, input_hash = EXCLUDED.input_hash, text = EXCLUDED.text, validated = EXCLUDED.validated, created_at = now()`;
  } catch (e) {
    console.error(`[summary] team ${teamId} failed:`, e instanceof Error ? e.message : e);
  }
}

/** Today's stored note, or the template computed now if there isn't one yet. */
export async function teamSummary(sql: Sql, teamId: number, report: Report): Promise<ReportSummary> {
  const [row] = await sql<any>`SELECT model, text, validated FROM summaries WHERE team_id = ${teamId} AND day = ${today()}::date`;
  return row ? fromRow(row) : { text: templateSummary(buildFindings(report)), source: "template", model: null };
}

/** Public sample: generate when its facts change (about once a day), otherwise serve the stored note. */
export async function sampleSummary(sql: Sql, report: Report, llm: Llm | null = llmFromEnv()): Promise<ReportSummary> {
  const f = buildFindings(report);
  const hash = inputHash(f, llm?.model ?? null);
  try {
    const [row] = await sql<any>`SELECT model, text, validated, input_hash FROM sample_summaries WHERE day = ${today()}::date`;
    if (row?.input_hash === hash) return fromRow(row);
    const s = await summarize(f, llm);
    log("sample", s);
    await sql`
      INSERT INTO sample_summaries (day, model, input_hash, text, validated)
      VALUES (${today()}::date, ${s.model ?? "template"}, ${hash}, ${s.text}, ${s.source === "ai"})
      ON CONFLICT (day) DO UPDATE SET model = EXCLUDED.model, input_hash = EXCLUDED.input_hash, text = EXCLUDED.text, validated = EXCLUDED.validated, created_at = now()`;
    return { text: s.text, source: s.source, model: s.model };
  } catch (e) {
    console.error("[summary] sample failed:", e instanceof Error ? e.message : e);
    return { text: templateSummary(f), source: "template", model: null };
  }
}
