// The only thing the model sees: a small JSON object of already-computed facts.
// Numbers are pre-formatted exactly as the page shows them, so the model can quote them verbatim
// and the validator can check them. The model never sees raw data or computes anything.

import type { Report } from "../report/build.ts";

export type Findings = {
  team: string;
  status: "runs_out" | "resets_first" | "no_burn" | "no_data" | "out_of_credits";
  days_left?: string;
  pause_date?: string;
  /** Days between the pause and the reset: how long sites stay paused. */
  paused_days?: string;
  reset_date: string;
  credits_left: string;
  credits_per_day?: string;
  top_project?: { name: string; credits: string; share_pct: string; production_deploys: string; bandwidth_gb: string };
  team_wide_credits?: string;
  credits_per_production_deploy: string;
  overnight: { kind: string; project: string | null; finding: string }[];
};

const DAY_FMT: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" };
export const day = (iso: string) => new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso).toLocaleDateString("en-GB", DAY_FMT).replace(",", "");
export const credits = (c: number) => (c >= 100 ? String(Math.round(c)) : c >= 10 ? c.toFixed(1) : c.toFixed(2));
export const rate = (v: number) => (v < 1 ? v.toFixed(2) : v.toFixed(1));
const days = (d: number) => (d < 10 ? d.toFixed(1) : String(Math.round(d)));

export function buildFindings(r: Report): Findings {
  const f = r.forecast;
  const status: Findings["status"] = r.operationalMode ? "out_of_credits" : f.kind;
  const top = r.projects[0];
  return {
    team: r.team.name,
    status,
    ...(f.kind === "runs_out"
      ? { days_left: days(f.daysLeft), pause_date: day(f.pauseAt), paused_days: String(Math.round((Date.parse(r.period.end) - Date.parse(f.pauseAt)) / 86_400_000)) }
      : {}),
    reset_date: day(r.period.end),
    credits_left: credits(r.balance.available),
    ...("burnPerDay" in f ? { credits_per_day: rate(f.burnPerDay) } : {}),
    ...(top
      ? {
          top_project: {
            name: top.name,
            credits: credits(top.credits),
            share_pct: String(Math.round(top.share * 100)),
            production_deploys: String(top.deploys),
            bandwidth_gb: (top.bandwidthBytes / 2 ** 30).toFixed(1),
          },
        }
      : {}),
    ...(r.unattributed.credits >= 0.01 ? { team_wide_credits: credits(r.unattributed.credits) } : {}),
    credits_per_production_deploy: String(r.unitCosts.productionDeploy),
    overnight: r.anomalies.slice(0, 3).map((a) => ({ kind: a.kind, project: a.projectName, finding: a.text })),
  };
}

/** The facts a note may quote, each with the label the check dialog shows. The validator allows exactly these. */
export function labelledFacts(f: Findings): { fact: string; text: string }[] {
  const out: { fact: string; text: string }[] = [];
  const add = (fact: string, text?: string) => text && out.push({ fact, text });
  add("Days left", f.days_left);
  add("Pause date", f.pause_date);
  add("Days paused before the reset", f.paused_days);
  add("Credits left", f.credits_left);
  add("Credits a day", f.credits_per_day);
  add("Reset date", f.reset_date);
  if (f.top_project) {
    const p = f.top_project;
    add(`${p.name}, credits`, p.credits);
    add(`${p.name}, share of use (%)`, p.share_pct);
    add(`${p.name}, production deploys`, p.production_deploys);
    add(`${p.name}, bandwidth (GB)`, p.bandwidth_gb);
  }
  add("Team-wide credits", f.team_wide_credits);
  add("Credits per production deploy", f.credits_per_production_deploy);
  for (const o of f.overnight) add(`Overnight, ${o.project ?? "team"}`, o.finding);
  return out;
}
