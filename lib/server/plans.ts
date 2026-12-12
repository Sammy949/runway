// Stores rescue plans and re-prices them on every read. The model is asked at most once a day per team
// (plus up to two "try again"), and at most a few times a day for the public sample. The model's actions are
// stored as proposed; savings are always recomputed from today's numbers, so a stored plan never goes stale.

import type { Report } from "../report/build.ts";
import { simulate, type PlanResult } from "../domain/plan.ts";
import { llmFromEnv, type Llm } from "../ai/llm.ts";
import { planFacts, planHash, proposePlan } from "../ai/plan.ts";
import type { Sql } from "./db.ts";

export const MAX_CALLS_A_DAY = 3;

export type PlanView = { result: PlanResult; model: string | null };
type Stored = { ok: boolean; reason?: string; actions?: unknown[] };

const today = (now = Date.now()) => new Date(now).toISOString().slice(0, 10);

function present(stored: Stored, model: string | null, report: Report): PlanView | null {
  if (!report.planBasis) return null;
  if (!stored.ok) return { result: { ok: false, reason: stored.reason ?? "rejected" }, model };
  return { result: simulate(report.planBasis, stored.actions ?? [], null), model };
}

async function row(sql: Sql, teamId: number | null) {
  const [r] = await sql<any>`SELECT model, result, calls FROM plans WHERE COALESCE(team_id, 0) = ${teamId ?? 0} AND day = ${today()}::date`;
  return r as { model: string | null; result: Stored; calls: number } | undefined;
}

/** Today's plan if one exists. Never calls the model. */
export async function storedPlan(sql: Sql, teamId: number | null, report: Report): Promise<PlanView | null> {
  const r = await row(sql, teamId);
  return r ? present(r.result, r.model, report) : null;
}

export type MakeResult = { view: PlanView } | { error: "nothing_to_plan" | "limit" | "ai_off" };

/** Returns today's plan, asking the model only if there is none yet (or `again` and calls remain). */
export async function makePlan(sql: Sql, teamId: number | null, report: Report, again = false, llm: Llm | null = llmFromEnv()): Promise<MakeResult> {
  const basis = report.planBasis;
  if (!basis || basis.burnPerDay <= basis.safePerDay) return { error: "nothing_to_plan" };
  const r = await row(sql, teamId);
  if (r && !again) return { view: present(r.result, r.model, report)! };
  if (r && r.calls >= MAX_CALLS_A_DAY) return { error: "limit" };
  if (!llm) return { error: "ai_off" };

  const facts = planFacts(basis, report);
  const out = await proposePlan(basis, facts, llm);
  const stored: Stored = out.result.ok
    ? { ok: true, actions: out.result.actions.map(({ saves: _s, ...a }) => a) }
    : { ok: false, reason: out.result.reason };
  if (!out.result.ok) console.warn(`[plan] ${teamId ?? "sample"}: rejected (${out.result.reason})`);
  await sql`
    INSERT INTO plans (team_id, day, model, input_hash, result)
    VALUES (${teamId}, ${today()}::date, ${out.model}, ${planHash(facts, out.model)}, ${JSON.stringify(stored)}::jsonb)
    ON CONFLICT (COALESCE(team_id, 0), day) DO UPDATE SET model = EXCLUDED.model, input_hash = EXCLUDED.input_hash, result = EXCLUDED.result,
      calls = plans.calls + 1, created_at = now()`;
  return { view: present(stored, out.model, report)! };
}
