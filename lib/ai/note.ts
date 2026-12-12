// The morning note is two parts. Runway writes the first sentence (the date) itself; the model writes the
// rest from one lead finding that code picked. The model sees only that finding and the unit costs, so it
// can't get the date wrong, skip it, or pair unrelated totals into a false claim.

import { CREDITS } from "../domain/credits.ts";
import type { Findings } from "./findings.ts";

/** Runway's own first sentence: the pause date first, never a greeting. */
export function openingSentence(f: Findings): string {
  switch (f.status) {
    case "out_of_credits":
      return `Credits have run out, so deploys have stopped until the reset on ${f.reset_date}.`;
    case "runs_out":
      return f.paused_days && f.paused_days !== "0"
        ? `Credits run out ${f.pause_date}, ${f.paused_days} days before the reset on ${f.reset_date}.`
        : `Credits run out ${f.pause_date}, just before the reset on ${f.reset_date}.`;
    case "resets_first":
      return `Credits last until the reset on ${f.reset_date}, with ${f.credits_left} left at ${f.credits_per_day} a day.`;
    case "no_burn":
      return `Credits last until the reset on ${f.reset_date}, with ${f.credits_left} left and none used recently.`;
    default:
      return "Not enough history yet to forecast.";
  }
}

export type NoteFacts = {
  /** The one thing code picked for today. */
  lead:
    | { project: string; overnight: string[] }
    | { project: string; credits: string; production_deploys: string; bandwidth_gb: string };
  /** A team-wide jump yesterday, when the lead is the top project (team jumps don't name a cause). */
  team_overnight?: string;
  costs: { credits_per_production_deploy: string; credits_per_gb_served: string; credits_per_10000_requests: string };
};

const TEAM_KINDS = new Set(["burn_jump", "ai_jump"]);

/** Lead: a project with an overnight finding (all of that project's findings), otherwise the top project. */
export function noteFacts(f: Findings): NoteFacts | null {
  const costs = {
    credits_per_production_deploy: String(CREDITS.productionDeploy),
    credits_per_gb_served: String(CREDITS.perGiB),
    credits_per_10000_requests: String(CREDITS.per10kRequests),
  };
  const flagged = f.overnight.find((o) => o.project && !TEAM_KINDS.has(o.kind));
  if (flagged?.project) {
    return { lead: { project: flagged.project, overnight: f.overnight.filter((o) => o.project === flagged.project).map((o) => o.finding) }, costs };
  }
  const p = f.top_project;
  if (!p) return null;
  const team = f.overnight.find((o) => TEAM_KINDS.has(o.kind));
  return {
    lead: { project: p.name, credits: p.credits, production_deploys: p.production_deploys, bandwidth_gb: p.bandwidth_gb },
    ...(team ? { team_overnight: team.finding } : {}),
    costs,
  };
}

/** The facts the model's part may quote, labelled as the check dialog shows them. The validator allows exactly these. */
export function labelledNoteFacts(n: NoteFacts): { fact: string; text: string }[] {
  const out: { fact: string; text: string }[] = [];
  const l = n.lead;
  if ("overnight" in l) for (const o of l.overnight) out.push({ fact: `Overnight, ${l.project}`, text: o });
  else {
    out.push({ fact: `${l.project}, credits this period`, text: l.credits });
    out.push({ fact: `${l.project}, production deploys this period`, text: l.production_deploys });
    out.push({ fact: `${l.project}, bandwidth this period (GB)`, text: l.bandwidth_gb });
  }
  if (n.team_overnight) out.push({ fact: "Overnight, team", text: n.team_overnight });
  out.push({ fact: "Credits per production deploy", text: n.costs.credits_per_production_deploy });
  out.push({ fact: "Credits per GB served", text: n.costs.credits_per_gb_served });
  out.push({ fact: "Credits per 10,000 requests", text: n.costs.credits_per_10000_requests });
  return out;
}

/** Splits a stored AI note into Runway's sentence and the model's part. Null if it wasn't built that way. */
export function splitNote(text: string, f: Findings): { opening: string; rest: string } | null {
  const opening = openingSentence(f);
  return text.startsWith(`${opening} `) ? { opening, rest: text.slice(opening.length + 1) } : null;
}

/** Runway's own version of the model's part, from the same lead facts. Used by the fallback note and the offline fixture. */
export function runwayRest(n: NoteFacts): string {
  const l = n.lead;
  if ("overnight" in l) return l.overnight[0] ?? "";
  const mostlyDeploys = Number(l.production_deploys) > 0 && Number(l.production_deploys) * Number(n.costs.credits_per_production_deploy) >= Number(l.credits) / 2;
  return mostlyDeploys
    ? `Most of the spend is ${l.project}: ${l.production_deploys} production deploys, ${l.credits} credits. Deploy less often to production; deploy previews are free.`
    : `${l.project} has used the most this period, ${l.credits} credits. Start with ${l.project}'s bandwidth.`;
}
