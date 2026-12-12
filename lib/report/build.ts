// Turns stored daily data into the morning report. Pure: same input, same report.
// Real teams (from the database) and the sample team (lib/report/demo.ts) both go through here.

import { CREDITS, bandwidthCredits, type Meter } from "../domain/credits.ts";
import { forecast, type Forecast } from "../domain/forecast.ts";
import type { Anomaly } from "../domain/anomalies.ts";
import { planBasis, type PlanBasis } from "../domain/plan.ts";
import { flaggedSiteIds, limitStatus, supportMessage, type LimitFlags, type LimitStatus } from "../domain/limits.ts";

export type ReportInput = {
  team: { name: string; plan: string | null; sample: boolean; slug?: string | null };
  now: number;
  balance: { used: number; available: number; total: number };
  period: { start: string; end: string }; // ISO
  operationalMode: boolean;
  teamDaily: { date: string; total: number; byMeter: Partial<Record<Meter, number>>; live: boolean }[];
  projects: { id: string; name: string; url: string | null; netlifyId?: string }[];
  projectDaily: { projectId: string; date: string; deploys: number; bandwidthBytes: number }[];
  anomalies: Anomaly[];
  lastSnapshotAt: string | null;
  limitFlags?: LimitFlags | null; // Netlify's over-limit flags at the last snapshot
  /** Requests per project per UTC day, summed from Runway's hourly snapshots (Netlify keeps 24h). */
  requestDaily?: { projectId: string; date: string; requests: number }[];
};

export type ProjectRow = {
  id: string; name: string; url: string | null;
  credits: number; share: number; deploys: number; deployCredits: number; bandwidthBytes: number; bandwidthCredits: number;
  /** Production deploys after the last day Netlify has split by meter (usually today's). In the balance already, not yet in `meters`. */
  deploysNotItemised: number;
};

export type Report = {
  team: ReportInput["team"];
  asOf: string;
  lastSnapshotAt: string | null;
  balance: ReportInput["balance"];
  period: ReportInput["period"];
  operationalMode: boolean;
  forecast: Forecast;
  headline: string;
  burn: { date: string; total: number; live: boolean; byMeter: Partial<Record<Meter, number>> }[]; // last 14 completed days + today
  meters: Partial<Record<Meter, number>>; // this period's team usage by meter, through `metersThrough`
  /** Last day Netlify has split by meter, and credits used since then (in the balance, not yet in `meters`). */
  metersThrough: string | null;
  notInMeters: number;
  projects: ProjectRow[];
  unattributed: { credits: number; byMeter: Partial<Record<Meter, number>>; notItemised: number }; // notItemised: usage Netlify hasn't split by meter yet (today so far)
  anomalies: (Anomaly & { projectName: string | null; text: string })[];
  unitCosts: typeof CREDITS;
  /** Netlify's over-limit flags against the real balance; `message` is a ready support ticket when stuck. */
  limits: LimitStatus & { flaggedSites: string[]; message: string | null; deploysLeft: number };
  /** What a rescue plan can cut, per day, at the forecast's weighting. Null when nothing is burning. */
  planBasis: PlanBasis | null;
  /** Request history Runway has stored: completed days kept, and the last 14 days per project. */
  requests: { days: number; since: string | null; dates: string[]; rows: { id: string; name: string; daily: number[]; latest: number }[] };
  /** Morning note. Filled by the server after buildReport (stored AI text, or the template). */
  summary: {
    text: string; source: "ai" | "template"; model: string | null;
    /** AI notes: Runway's own first sentence. The checks cover only the model's part after it. */
    opening?: string;
    /** Each number in the note and the fact it matched (AI notes). */
    checks?: { value: string; fact: string; ok: boolean }[];
    /** Why Runway's own sentence is shown (template notes), in plain words. */
    reason?: string;
  } | null;
};

const DAY = 86_400_000;

export function buildReport(input: ReportInput): Report {
  const { now, balance, period } = input;
  const periodStart = Date.parse(period.start);
  const inPeriod = (date: string) => Date.parse(`${date}T00:00:00Z`) + DAY > periodStart;
  const daily = [...input.teamDaily].sort((a, b) => a.date.localeCompare(b.date));

  const completed = daily.filter((d) => !d.live);
  const f = forecast(completed.map((d) => ({ date: d.date, credits: d.total })), balance.available, now, period.end);

  // Per project, current period.
  const rows = new Map<string, ProjectRow>();
  for (const p of input.projects) rows.set(p.id, { id: p.id, name: p.name, url: p.url, credits: 0, share: 0, deploys: 0, deployCredits: 0, bandwidthBytes: 0, bandwidthCredits: 0, deploysNotItemised: 0 });
  // Netlify's per-meter history ends at the last completed day; the deploy list and the balance are live.
  const metersThrough = completed.at(-1)?.date ?? null;
  for (const d of input.projectDaily) {
    const r = rows.get(d.projectId);
    if (!r || !inPeriod(d.date)) continue;
    r.deploys += d.deploys;
    r.bandwidthBytes += d.bandwidthBytes;
    if (metersThrough === null || d.date > metersThrough) r.deploysNotItemised += d.deploys;
  }
  for (const r of rows.values()) {
    r.deployCredits = r.deploys * CREDITS.productionDeploy;
    r.bandwidthCredits = bandwidthCredits(r.bandwidthBytes);
    r.credits = r.deployCredits + r.bandwidthCredits;
  }
  // Shares are of the live balance, which includes today's deploys like the project rows do.
  // Netlify's balance can lag a fresh deploy by minutes; never show shares over 100%.
  const shareBase = Math.max(balance.used, [...rows.values()].reduce((s, r) => s + r.credits, 0));
  for (const r of rows.values()) r.share = shareBase > 0 ? r.credits / shareBase : 0;
  const projects = [...rows.values()].filter((r) => r.credits > 0).sort((a, b) => b.credits - a.credits);

  // What is left after measured per-project meters, broken down by the team-level meters.
  const periodMeters: Partial<Record<Meter, number>> = {};
  for (const d of daily.filter((x) => inPeriod(x.date)))
    for (const [m, v] of Object.entries(d.byMeter)) periodMeters[m as Meter] = (periodMeters[m as Meter] ?? 0) + (v ?? 0);
  const attributedDeploys = projects.reduce((s, p) => s + p.deployCredits, 0);
  const attributedBw = projects.reduce((s, p) => s + p.bandwidthCredits, 0);
  const rest: Partial<Record<Meter, number>> = { ...periodMeters };
  rest.deploys = Math.max(0, (rest.deploys ?? 0) - attributedDeploys);
  rest.bandwidth = Math.max(0, (rest.bandwidth ?? 0) - attributedBw);
  for (const k of Object.keys(rest) as Meter[]) if ((rest[k] ?? 0) < 0.005) delete rest[k];
  const unattributedCredits = Math.max(0, balance.used - projects.reduce((s, p) => s + p.credits, 0));

  const names = new Map(input.projects.map((p) => [p.id, p.name]));
  // "Overnight" means the latest checked day only; older findings would contradict it.
  const latestDay = input.anomalies.reduce((m, a) => (a.day > m ? a.day : m), "");
  const yesterday = new Date(now - 86_400_000).toISOString().slice(0, 10);
  const when = latestDay === yesterday ? "yesterday" : `on ${new Date(`${latestDay}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).replace(",", "")}`;
  const anomalies = input.anomalies
    .filter((a) => a.day === latestDay)
    .map((a) => {
      const projectName = a.projectId ? names.get(a.projectId) ?? null : null;
      return { ...a, projectName, text: describe(a, projectName, when) };
    })
    .sort((a, b) => (a.severity === b.severity ? 0 : a.severity === "high" ? -1 : 1));

  return {
    team: input.team,
    asOf: new Date(now).toISOString(),
    lastSnapshotAt: input.lastSnapshotAt,
    balance,
    period,
    operationalMode: input.operationalMode,
    forecast: f,
    headline: headline(f, input.operationalMode),
    burn: daily.slice(-15).map((d) => ({ date: d.date, total: d.total, live: d.live, byMeter: d.byMeter })),
    meters: periodMeters,
    metersThrough,
    notInMeters: Math.max(0, balance.used - Object.values(periodMeters).reduce((a, b) => a + (b ?? 0), 0)),
    projects,
    unattributed: { credits: unattributedCredits, byMeter: rest, notItemised: Math.max(0, unattributedCredits - Object.values(rest).reduce((a, b) => a + (b ?? 0), 0)) },
    anomalies,
    limits: limitsFor(input),
    requests: requestHistory(input),
    planBasis: basisFor(input, f, completed.map((d) => d.date)),
    unitCosts: CREDITS,
    summary: null,
  };
}

/** A "normal day" below this is treated as this, so a quiet team's usual doesn't turn every deploy into a 900x jump. */
export const NORMAL_DAY_FLOOR = 1;

export const fmtDays = (d: number) => (d < 10 ? d.toFixed(1) : String(Math.round(d)));
const fmtCredits = (c: number) => (c >= 100 ? String(Math.round(c)) : c >= 10 ? c.toFixed(1) : c.toFixed(2));
const fmtBytes = (b: number) => (b >= 2 ** 30 ? `${(b / 2 ** 30).toFixed(1)} GB` : `${Math.round(b / 2 ** 20)} MB`);
const fmtInt = (n: number) => Math.round(n).toLocaleString("en-US");

export function headline(f: Forecast, operationalMode: boolean): string {
  if (operationalMode) return "Your team is out of credits. Deploys have stopped and sites are running on reserve.";
  switch (f.kind) {
    case "runs_out":
      return f.daysLeft < 1
        ? "Your team could run out of credits today. All team sites would pause."
        : `Your team could run out of credits in ${fmtDays(f.daysLeft)} days. All team sites would pause.`;
    case "resets_first":
      return "Your credits reset before they run out at the current pace.";
    case "no_burn":
      return "No credits used recently. Nothing is at risk.";
    case "no_data":
      return "Not enough history yet to forecast. Check back after the first full day.";
  }
}

export function describe(a: Anomaly, project: string | null, when = "yesterday"): string {
  const e = a.evidence as Record<string, number>;
  const p = project ?? "One project";
  switch (a.kind) {
    case "bot_spike":
      return `${p}'s requests jumped to ${fmtInt(e.requests)} ${when}, against a usual ${fmtInt(e.trailing_median)}. Check its logs for automated traffic.`;
    case "traffic_spike":
      return `${p} served ${fmtBytes(e.bandwidth_bytes)} ${when}, ${e.ratio}x its usual. Check for bots or an unexpectedly heavy file.`;
    case "deploy_loop":
      return `Production deploys are unusually high on ${p}: ${e.deploys_today} ${when}, costing ${e.credits_today} credits. Check your deploy workflow before more credits go.`;
    case "burn_jump": {
      // Against a near-zero usual, a ratio means nothing ("993.8x"): floor the usual at 1 credit, and past 20x say the numbers.
      const usual = Math.max(NORMAL_DAY_FLOOR, e.trailing_median);
      if (e.credits > 20 * usual) {
        return `Your team used ${fmtCredits(e.credits)} credits ${when}; most days use ${e.trailing_median < NORMAL_DAY_FLOOR ? `under ${NORMAL_DAY_FLOOR}` : `about ${fmtCredits(e.trailing_median)}`}.`;
      }
      return `Your team used ${fmtCredits(e.credits)} credits ${when}, ${(e.credits / usual).toFixed(1)}x a normal day.`;
    }
    case "ai_jump":
      return `AI usage cost ${fmtCredits(e.ai_credits)} credits ${when}, ${e.ratio}x the usual.`;
  }
}

function basisFor(input: ReportInput, f: Forecast, dates: string[]): PlanBasis | null {
  if (!("burnPerDay" in f) || f.burnPerDay <= 0) return null;
  const days = dates.slice(-7);
  const byKey = new Map(input.projectDaily.map((d) => [`${d.projectId}|${d.date}`, d]));
  const team = new Map(input.teamDaily.map((d) => [d.date, d]));
  const reqs = new Map<string, number>();
  for (const d of input.requestDaily ?? []) reqs.set(`${d.projectId}|${d.date}`, (reqs.get(`${d.projectId}|${d.date}`) ?? 0) + d.requests);
  const meter = (m: Meter) => days.map((date) => ({ date, value: team.get(date)?.byMeter[m] ?? 0 }));
  return planBasis({
    creditsLeft: input.balance.available,
    daysToReset: Math.max(0, (Date.parse(input.period.end) - input.now) / DAY),
    burnPerDay: f.burnPerDay,
    projects: input.projects.map((p) => ({
      name: p.name,
      deploys: days.map((date) => ({ date, value: byKey.get(`${p.id}|${date}`)?.deploys ?? 0 })),
      bandwidthGB: days.map((date) => ({ date, value: (byKey.get(`${p.id}|${date}`)?.bandwidthBytes ?? 0) / 2 ** 30 })),
      requests: days.map((date) => ({ date, value: reqs.get(`${p.id}|${date}`) ?? 0 })),
    })).filter((p) => [p.deploys, p.bandwidthGB, p.requests].some((s) => s.some((d) => d.value > 0))),
    meters: { requests: meter("requests"), compute: meter("compute"), ai: meter("ai") },
  });
}

function requestHistory(input: ReportInput): Report["requests"] {
  const today = new Date(input.now).toISOString().slice(0, 10);
  const done = (input.requestDaily ?? []).filter((d) => d.date < today);
  const kept = [...new Set(done.map((d) => d.date))].sort();
  // Last 14 completed days, but never before the first stored day: no data is not zero requests.
  const dates = Array.from({ length: 14 }, (_, i) => new Date(Date.parse(`${today}T00:00:00Z`) - (14 - i) * DAY).toISOString().slice(0, 10))
    .filter((d) => kept.length > 0 && d >= kept[0]);
  const by = new Map<string, number>();
  for (const d of done) by.set(`${d.projectId}|${d.date}`, (by.get(`${d.projectId}|${d.date}`) ?? 0) + d.requests);
  const rows = input.projects
    .map((p) => {
      const daily = dates.map((date) => by.get(`${p.id}|${date}`) ?? 0);
      return { id: p.id, name: p.name, daily, latest: daily.at(-1) ?? 0 };
    })
    .filter((r) => r.daily.some((v) => v > 0))
    .sort((a, b) => b.latest - a.latest || b.daily.reduce((x, y) => x + y, 0) - a.daily.reduce((x, y) => x + y, 0));
  return { days: kept.length, since: kept[0] ?? null, dates, rows };
}

function limitsFor(input: ReportInput): Report["limits"] {
  const st = limitStatus(input.limitFlags ?? null, input.balance.available, input.operationalMode);
  const deploysLeft = Math.max(0, Math.floor(input.balance.available / CREDITS.productionDeploy));
  if (st.kind !== "stuck" && st.kind !== "over_limit") return { ...st, flaggedSites: [], message: null, deploysLeft };
  const byNetlifyId = new Map(input.projects.filter((p) => p.netlifyId).map((p) => [p.netlifyId!, p.name]));
  const flaggedSites = flaggedSiteIds(st.flags).map((id) => byNetlifyId.get(id) ?? id);
  const message = st.kind === "stuck"
    ? supportMessage({ teamName: input.team.name, teamSlug: input.team.slug ?? null, available: input.balance.available, total: input.balance.total,
        periodStart: input.period.start, checkedAt: input.lastSnapshotAt ?? new Date(input.now).toISOString(), flags: st.flags })
    : null;
  return { ...st, flaggedSites, message, deploysLeft };
}
