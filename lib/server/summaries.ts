// Stores and serves the morning note. The model is only ever called here, from the snapshot (real teams)
// or at most once per changed sample (public sample team). Page views read from the database.

import type { Report } from "../report/build.ts";
import { buildFindings, labelledFacts } from "../ai/findings.ts";
import { llmFromEnv, type Llm } from "../ai/llm.ts";
import { inputHash, summarize, type Summary } from "../ai/summary.ts";
import { templateSummary } from "../ai/template.ts";
import { checksFor, fallbackReason } from "../ai/checks.ts";
import { labelledNoteFacts, noteFacts, splitNote } from "../ai/note.ts";
import { namesIn } from "../ai/numbers.ts";
import type { Findings } from "../ai/findings.ts";
import type { Sql } from "./db.ts";

export type ReportSummary = NonNullable<Report["summary"]>;

const today = (now = Date.now()) => new Date(now).toISOString().slice(0, 10);
/** Adds what the page shows about the check: matched numbers for AI notes, the reason for template notes. */
/** Names the note may mention beyond the findings; removed before numbers are checked. */
const namesOf = (r: Report) => [r.team.name, r.team.slug ?? "", ...r.projects.map((p) => p.name)].filter(Boolean);
const explain = (text: string, source: "ai" | "template", model: string | null, reason: string | null, f: Findings, extra: string[]): ReportSummary => {
  if (source !== "ai") return { text, source, model: null, reason: fallbackReason(reason) };
  const names = namesIn(f, extra);
  // Runway wrote the first sentence; only the model's part is checked against the facts the model was given.
  const split = splitNote(text, f);
  const facts = noteFacts(f);
  if (split && facts) return { text, source, model, opening: split.opening, checks: checksFor(split.rest, labelledNoteFacts(facts), names) };
  return { text, source, model, checks: checksFor(text, labelledFacts(f), names) }; // notes written before prompt v3
};
const fromRow = (r: any, f: Findings, names: string[]): ReportSummary =>
  explain(r.text, r.validated && r.model !== "template" ? "ai" : "template", r.model === "template" ? null : r.model, r.reason, f, names);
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
    const s = await summarize(f, llm, namesOf(report));
    log(`team ${teamId}`, s);
    await sql`
      INSERT INTO summaries (team_id, day, model, input_hash, text, validated, reason)
      VALUES (${teamId}, ${today()}::date, ${s.model ?? "template"}, ${hash}, ${s.text}, ${s.source === "ai"}, ${s.reason ?? null})
      ON CONFLICT (team_id, day) DO UPDATE SET model = EXCLUDED.model, input_hash = EXCLUDED.input_hash, text = EXCLUDED.text, validated = EXCLUDED.validated, reason = EXCLUDED.reason, created_at = now()`;
  } catch (e) {
    console.error(`[summary] team ${teamId} failed:`, e instanceof Error ? e.message : e);
  }
}

/** Today's stored note, or the template computed now if there isn't one yet. */
export async function teamSummary(sql: Sql, teamId: number, report: Report): Promise<ReportSummary> {
  const f = buildFindings(report);
  const [row] = await sql<any>`SELECT model, text, validated, reason FROM summaries WHERE team_id = ${teamId} AND day = ${today()}::date`;
  return row ? fromRow(row, f, namesOf(report)) : explain(templateSummary(f), "template", null, "pending", f, namesOf(report));
}

/** Public sample: generate when its facts change (about once a day), otherwise serve the stored note. */
export async function sampleSummary(sql: Sql, report: Report, llm: Llm | null = llmFromEnv()): Promise<ReportSummary> {
  const f = buildFindings(report);
  const hash = inputHash(f, llm?.model ?? null);
  try {
    const [row] = await sql<any>`SELECT model, text, validated, reason, input_hash FROM sample_summaries WHERE day = ${today()}::date`;
    if (row?.input_hash === hash) return fromRow(row, f, namesOf(report));
    const s = await summarize(f, llm, namesOf(report));
    log("sample", s);
    await sql`
      INSERT INTO sample_summaries (day, model, input_hash, text, validated, reason)
      VALUES (${today()}::date, ${s.model ?? "template"}, ${hash}, ${s.text}, ${s.source === "ai"}, ${s.reason ?? null})
      ON CONFLICT (day) DO UPDATE SET model = EXCLUDED.model, input_hash = EXCLUDED.input_hash, text = EXCLUDED.text, validated = EXCLUDED.validated, reason = EXCLUDED.reason, created_at = now()`;
    return explain(s.text, s.source, s.model, s.reason ?? null, f, namesOf(report));
  } catch (e) {
    console.error("[summary] sample failed:", e instanceof Error ? e.message : e);
    return explain(templateSummary(f), "template", null, "error", f, namesOf(report));
  }
}
