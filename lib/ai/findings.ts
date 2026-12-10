// The only thing the model sees: a small JSON object of already-computed facts.
// Numbers are pre-formatted exactly as the page shows them, so the model can quote them verbatim
// and the validator can check them. The model never sees raw data or computes anything.

import type { Report } from "../report/build.ts";

export type Findings = {
  team: string;
  status: "runs_out" | "resets_first" | "no_burn" | "no_data" | "out_of_credits";
  days_left?: string;
  pause_date?: string;
  reset_date: string;
  credits_left: string;
  credits_per_day?: string;
  top_project?: { name: string; credits: string; share_pct: string; production_deploys: string; bandwidth_gb: string };
  team_wide_credits?: string;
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
    ...(f.kind === "runs_out" ? { days_left: days(f.daysLeft), pause_date: day(f.pauseAt) } : {}),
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
    overnight: r.anomalies.slice(0, 3).map((a) => ({ kind: a.kind, project: a.projectName, finding: a.text })),
  };
}
