// Rescue plan simulator. The model proposes actions; this file decides what each one would save,
// using the same weighted daily rates the forecast uses, and whether the plan reaches the reset.
// Pure: no I/O, no model. Anything it can't verify is rejected, never shown.

import { CREDITS, requestCredits } from "./credits.ts";
import { ewma } from "./forecast.ts";

/** What can be cut, per day, at the forecast's weighting. EWMA is linear, so these parts sum to the burn rate. */
export type PlanBasis = {
  creditsLeft: number;
  daysToReset: number;
  burnPerDay: number;
  safePerDay: number;
  projects: {
    name: string; deploysPerDay: number; bandwidthGBPerDay: number; deployCreditsPerDay: number; bandwidthCreditsPerDay: number;
    requestsPerDay: number; requestCreditsPerDay: number; // from Runway's stored request history; 0 before it starts
  }[];
  meters: { requests: number; compute: number; ai: number }; // team-wide credits a day; requests = what projects don't account for
};

export type Action =
  | { kind: "cut_deploys"; project: string; to_per_week: number; why: string }
  | { kind: "cut_bandwidth"; project: string; pct: number; why: string }
  | { kind: "cut_requests"; project: string; pct: number; why: string }
  | { kind: "cut_meter"; meter: "requests" | "compute" | "ai"; pct: number; why: string };

export type CheckedAction = Action & { saves: number };

export type PlanResult =
  | { ok: true; actions: CheckedAction[]; saves: number; newPerDay: number; reachesReset: boolean; lastsDays: number }
  | { ok: false; reason: string };

export const PLAN_LIMITS = { minActions: 1, maxActions: 4, minPct: 5, maxPct: 90, minSavesPerDay: 0.05 } as const;

const NUM = /\d+(?:,\d{3})*(?:\.\d+)?/g;
const round2 = (n: number) => Math.round(n * 100) / 100;

type Series = { date: string; value: number }[];
const rateOf = (s: Series) => ewma([...s].sort((a, b) => a.date.localeCompare(b.date)).map((x) => x.value)) ?? 0;

/**
 * Builds the basis from completed days (oldest first not required). Each series must cover the same days the forecast used,
 * with zeros for days without activity, or the parts won't add up to the burn rate.
 */
export function planBasis(input: {
  creditsLeft: number; daysToReset: number; burnPerDay: number;
  projects: { name: string; deploys: Series; bandwidthGB: Series; requests: Series }[];
  meters: { requests: Series; compute: Series; ai: Series };
}): PlanBasis {
  const projects = input.projects.map((p) => {
    const deploysPerDay = rateOf(p.deploys), bandwidthGBPerDay = rateOf(p.bandwidthGB), requestsPerDay = rateOf(p.requests);
    return {
      name: p.name, deploysPerDay, bandwidthGBPerDay, requestsPerDay,
      deployCreditsPerDay: deploysPerDay * CREDITS.productionDeploy, bandwidthCreditsPerDay: bandwidthGBPerDay * CREDITS.perGiB, requestCreditsPerDay: requestCredits(requestsPerDay),
    };
  });
  // Request credits Runway can pin on a project come out of the team-wide meter, so the parts still sum to the burn.
  const pinned = projects.reduce((s, p) => s + p.requestCreditsPerDay, 0);
  return {
    creditsLeft: input.creditsLeft,
    daysToReset: input.daysToReset,
    burnPerDay: input.burnPerDay,
    safePerDay: input.daysToReset > 0 ? input.creditsLeft / input.daysToReset : 0,
    projects,
    meters: { requests: Math.max(0, rateOf(input.meters.requests) - pinned), compute: rateOf(input.meters.compute), ai: rateOf(input.meters.ai) },
  };
}

/** Parses the model's reply: the first JSON object in the text, with an `actions` array. */
export function parsePlan(text: string): { actions: unknown[] } | null {
  const start = text.indexOf("{"), end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const v = JSON.parse(text.slice(start, end + 1));
    return v && Array.isArray(v.actions) ? { actions: v.actions } : null;
  } catch {
    return null;
  }
}

/**
 * Checks every action against the team's own numbers and recomputes its saving.
 * `allowedNumbers`: numbers the model was shown; any other number in a `why` rejects the plan.
 * Pass null to re-price a plan whose reasons were already checked when it was made.
 */
export function simulate(basis: PlanBasis, raw: unknown[], allowedNumbers: Set<number> | null): PlanResult {
  const no = (reason: string): PlanResult => ({ ok: false, reason });
  if (raw.length < PLAN_LIMITS.minActions || raw.length > PLAN_LIMITS.maxActions) return no(`expected 1 to 4 actions, got ${raw.length}`);
  const seen = new Set<string>();
  const actions: CheckedAction[] = [];
  for (const [i, a] of raw.entries()) {
    const at = `action ${i + 1}`;
    if (!a || typeof a !== "object") return no(`${at} is not an object`);
    const x = a as Record<string, unknown>;
    const why = typeof x.why === "string" ? x.why.trim() : "";
    if (!why) return no(`${at} has no reason`);
    if (why.split(/\s+/).length > 30) return no(`${at} reason is too long`);
    const own = new Set([Number(x.pct), Number(x.to_per_week)]); // the action's own target may be quoted
    const unknown = (why.match(NUM) ?? []).map((n) => Number(n.replace(/,/g, ""))).filter((n) => allowedNumbers !== null && !allowedNumbers.has(n) && !own.has(n));
    if (unknown.length) return no(`${at} reason uses numbers not in the input: ${[...new Set(unknown)].join(", ")}`);

    if (x.kind === "cut_deploys" || x.kind === "cut_bandwidth" || x.kind === "cut_requests") {
      const p = basis.projects.find((q) => q.name === x.project);
      if (!p) return no(`${at} names an unknown project: ${String(x.project)}`);
      const key = `${x.kind}:${p.name}`;
      if (seen.has(key)) return no(`${at} repeats ${key}`);
      seen.add(key);
      if (x.kind === "cut_deploys") {
        const week = Number(x.to_per_week);
        if (!Number.isInteger(week) || week < 0) return no(`${at} needs a whole number of deploys a week`);
        const to = week / 7;
        if (to >= p.deploysPerDay) return no(`${at} doesn't cut deploys on ${p.name} (now ${round2(p.deploysPerDay * 7)} a week)`);
        actions.push({ kind: "cut_deploys", project: p.name, to_per_week: week, why, saves: (p.deploysPerDay - to) * CREDITS.productionDeploy });
      } else {
        const pct = Number(x.pct);
        if (!(pct >= PLAN_LIMITS.minPct && pct <= PLAN_LIMITS.maxPct)) return no(`${at} cut must be 5 to 90%`);
        const base = x.kind === "cut_bandwidth" ? p.bandwidthCreditsPerDay : p.requestCreditsPerDay;
        if (base < 0.01) return no(`${at} cuts ${x.kind === "cut_bandwidth" ? "bandwidth" : "requests"} ${p.name} barely uses`);
        actions.push({ kind: x.kind, project: p.name, pct, why, saves: base * (pct / 100) });
      }
    } else if (x.kind === "cut_meter") {
      const meter = x.meter;
      if (meter !== "requests" && meter !== "compute" && meter !== "ai") return no(`${at} names an unknown meter: ${String(meter)}`);
      if (seen.has(`meter:${meter}`)) return no(`${at} repeats ${meter}`);
      seen.add(`meter:${meter}`);
      const pct = Number(x.pct);
      if (!(pct >= PLAN_LIMITS.minPct && pct <= PLAN_LIMITS.maxPct)) return no(`${at} cut must be 5 to 90%`);
      if (basis.meters[meter] < 0.01) return no(`${at} cuts ${meter}, which the team barely uses`);
      actions.push({ kind: "cut_meter", meter, pct, why, saves: basis.meters[meter] * (pct / 100) });
    } else {
      return no(`${at} has an unknown kind: ${String(x.kind)}`);
    }
  }
  // Steps that save next to nothing are noise on the page; drop them (the plan still needs one real step).
  const real = actions.filter((a) => a.saves >= PLAN_LIMITS.minSavesPerDay);
  if (real.length === 0) return no("no step saves a meaningful amount");
  actions.splice(0, actions.length, ...real);
  const saves = actions.reduce((s, a) => s + a.saves, 0);
  const newPerDay = Math.max(0, basis.burnPerDay - saves);
  const lastsDays = newPerDay > 0 ? basis.creditsLeft / newPerDay : Infinity;
  return { ok: true, actions, saves, newPerDay, reachesReset: lastsDays >= basis.daysToReset, lastsDays };
}
