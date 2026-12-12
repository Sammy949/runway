// Rescue plan: the model proposes actions from a closed list, lib/domain/plan.ts checks and prices them.
// The model sees only pre-formatted facts, like the morning note. It never sees raw data or computes savings.

import { createHash } from "node:crypto";
import type { Report } from "../report/build.ts";
import type { PlanBasis, PlanResult } from "../domain/plan.ts";
import { parsePlan, simulate } from "../domain/plan.ts";
import type { Llm } from "./llm.ts";
import { numbersIn } from "./validate.ts";

export const PLAN_PROMPT_VERSION = 2;

export type PlanFacts = {
  credits_left: string;
  days_to_reset: string;
  credits_per_day_now: string;
  credits_per_day_to_reach_reset: string;
  credits_per_day_to_cut: string;
  projects: { name: string; production_deploys_per_week: string; deploy_credits_per_day: string; bandwidth_gb_per_day: string; bandwidth_credits_per_day: string; requests_per_day: string; request_credits_per_day: string }[];
  team_wide_credits_per_day: { requests: string; compute: string; ai: string };
  overnight: string[];
};

const n2 = (v: number) => (v >= 100 ? String(Math.round(v)) : v >= 10 ? v.toFixed(1) : v.toFixed(2));

export function planFacts(b: PlanBasis, r: Report): PlanFacts {
  return {
    credits_left: n2(b.creditsLeft),
    days_to_reset: b.daysToReset.toFixed(1),
    credits_per_day_now: n2(b.burnPerDay),
    credits_per_day_to_reach_reset: n2(b.safePerDay),
    credits_per_day_to_cut: n2(Math.max(0, b.burnPerDay - b.safePerDay)),
    projects: [...b.projects]
      .sort((x, y) => y.deployCreditsPerDay + y.bandwidthCreditsPerDay + y.requestCreditsPerDay - (x.deployCreditsPerDay + x.bandwidthCreditsPerDay + x.requestCreditsPerDay))
      .slice(0, 8)
      .map((p) => ({
        name: p.name,
        production_deploys_per_week: (p.deploysPerDay * 7).toFixed(1),
        deploy_credits_per_day: n2(p.deployCreditsPerDay),
        bandwidth_gb_per_day: p.bandwidthGBPerDay.toFixed(2),
        bandwidth_credits_per_day: n2(p.bandwidthCreditsPerDay),
        requests_per_day: Math.round(p.requestsPerDay).toLocaleString("en-US"),
        request_credits_per_day: n2(p.requestCreditsPerDay),
      })),
    team_wide_credits_per_day: { requests: n2(b.meters.requests), compute: n2(b.meters.compute), ai: n2(b.meters.ai) },
    overnight: r.anomalies.slice(0, 3).map((a) => a.text),
  };
}

export const PLAN_SYSTEM = `You plan how a Netlify team avoids running out of credits before its reset. When credits run out, every site on the team pauses.
You get the team's current daily spending, split by project and meter, and credits_per_day_to_cut: how much daily spending has to drop to reach the reset.
Propose 1 to 4 actions whose savings together cover credits_per_day_to_cut, biggest savings first. Runway works out what each action saves.
Allowed actions, and nothing else:
- {"kind":"cut_bandwidth","project":"<name>","pct":<5-90>,"why":"..."}  serve less data from one project.
- {"kind":"cut_requests","project":"<name>","pct":<5-90>,"why":"..."}  fewer requests to one project.
- {"kind":"cut_deploys","project":"<name>","to_per_week":<whole number>,"why":"..."}  fewer production deploys (15 credits each). Must be below the project's current deploys per week; 0 pauses them.
- {"kind":"cut_meter","meter":"requests"|"compute"|"ai","pct":<5-90>,"why":"..."}  team-wide spending no project accounts for.
How hard to cut:
- Traffic from bots or scrapers (an overnight spike far above usual) can be blocked almost entirely: 85 to 90.
- Normal visitor traffic: 10 to 30, through caching or smaller files.
- Deploys: batching changes, or pausing deploys until the reset.
"why" is one plain sentence under 20 words saying what to do. Do not put numbers, amounts or frequencies in it; Runway shows those. No dashes.
Use project names exactly as given. Reply with JSON only: {"actions":[...]}`;

export type PlanOutcome = { result: PlanResult; model: string | null; raw: string | null };

export function planHash(f: PlanFacts, model: string | null): string {
  return createHash("sha256").update(JSON.stringify({ v: PLAN_PROMPT_VERSION, model, f })).digest("hex");
}

/** Asks the model, then lets the simulator decide. Never throws. */
export async function proposePlan(b: PlanBasis, f: PlanFacts, llm: Llm | null): Promise<PlanOutcome> {
  if (!llm) return { result: { ok: false, reason: "ai off" }, model: null, raw: null };
  let raw: string;
  try {
    raw = await llm.complete(PLAN_SYSTEM, JSON.stringify(f), { maxTokens: 700, task: "plan" });
  } catch (e) {
    return { result: { ok: false, reason: e instanceof Error ? e.message : String(e) }, model: llm.model, raw: null };
  }
  const parsed = parsePlan(raw);
  if (!parsed) return { result: { ok: false, reason: "reply was not a JSON plan" }, model: llm.model, raw };
  return { result: simulate(b, parsed.actions, new Set(numbersIn(JSON.stringify(f)))), model: llm.model, raw };
}

/** Offline stand-in for local development: the biggest costs first, realistic cuts, no numbers in the reasons. */
export function fixturePlan(f: PlanFacts): { actions: unknown[] } {
  const spiky = new Set(f.projects.filter((p) => f.overnight.some((o) => o.startsWith(p.name))).map((p) => p.name));
  const options: { credits: number; action: Record<string, unknown> }[] = [];
  for (const p of f.projects) {
    const bw = Number(p.bandwidth_credits_per_day), dep = Number(p.deploy_credits_per_day);
    const rq = Number(p.request_credits_per_day);
    if (spiky.has(p.name) && rq > 0.01) options.push({ credits: rq * 0.85, action: { kind: "cut_requests", project: p.name, pct: 85, why: `Block the bots and scrapers hitting ${p.name}.` } });
    if (bw > 0.01) options.push({ credits: bw * (spiky.has(p.name) ? 0.8 : 0.2), action: { kind: "cut_bandwidth", project: p.name, pct: spiky.has(p.name) ? 85 : 20,
      why: spiky.has(p.name) ? `Block the automated traffic hitting ${p.name} with a firewall rule.` : `Cache and compress large assets on ${p.name}.` } });
    if (dep > 0.01) {
      const now = Number(p.production_deploys_per_week), to = Math.max(0, Math.ceil(now / 2) - (Math.ceil(now / 2) >= now ? 1 : 0));
      if (to < now) options.push({ credits: dep * (1 - to / now), action: { kind: "cut_deploys", project: p.name, to_per_week: to, why: `Batch changes on ${p.name} into fewer production deploys and use deploy previews.` } });
    }
  }
  const m = f.team_wide_credits_per_day;
  if (Number(m.compute) > 0.01) options.push({ credits: Number(m.compute) * 0.2, action: { kind: "cut_meter", meter: "compute", pct: 20, why: "Cache function responses that don't change per visitor." } });
  return { actions: options.filter((o) => o.credits >= 0.05).sort((a, b) => b.credits - a.credits).slice(0, 4).map((o) => o.action) };
}
