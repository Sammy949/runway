// End-to-end check: adapter + domain logic against the real team. Prints a text morning report.
// Usage: bun spike/live-report.ts   (NETLIFY_PAT from .env). Read-only.

import { netlifyClient } from "../lib/netlify/api.ts";
import { billableDeploys, byMeter } from "../lib/domain/credits.ts";
import { forecast } from "../lib/domain/forecast.ts";
import { attribute } from "../lib/domain/attribution.ts";
import { bandwidthSpike, burnJump } from "../lib/domain/anomalies.ts";

const nf = netlifyClient(process.env.NETLIFY_PAT!);
const [acct] = await nf.accounts();
const periodStart = Date.parse(acct.periodStart);
const now = Date.now();

const [credits, usage, history, sites] = await Promise.all([nf.credits(acct.slug), nf.creditUsage(acct.slug), nf.creditHistory(acct.slug), nf.sites(acct.slug)]);

// Forecast from completed days.
const daily = history.map((d) => ({ date: d.date, credits: Object.values(d.metrics).reduce((s, m) => s + m.credits, 0) }));
const f = forecast(daily, credits.available, now, acct.periodEnd);

// Reconciliation: does history (period days) + today's partial == live used?
const periodDays = daily.filter((d) => Date.parse(d.date + "T23:59:59Z") >= periodStart);
const histSum = periodDays.reduce((s, d) => s + d.credits, 0);
const meters = byMeter(usage);
const meterSum = Object.values(meters).reduce((a, b) => a + b, 0);

// Attribution over the period.
const hostToSite = new Map<string, string>();
for (const s of sites) for (const h of s.hosts) hostToSite.set(h, s.id);
const bw = await nf.bandwidthBySite(acct.id, periodStart, now);
const bwBySite = new Map<string, number>();
let bwUnmatched = 0;
for (const b of bw) {
  const id = hostToSite.get(b.host);
  if (id) bwBySite.set(id, (bwBySite.get(id) ?? 0) + b.bytes);
  else bwUnmatched += b.bytes;
}
const deploys = await Promise.all(sites.map(async (s) => [s.id, billableDeploys(await nf.productionDeploys(s.id, periodStart), periodStart, now).length] as const));
const a = attribute(
  credits.used,
  deploys.map(([id, n]) => ({ projectId: id, prodDeploys: n, bandwidthBytes: bwBySite.get(id) ?? 0, requests: null })),
);
const name = (id: string) => sites.find((s) => s.id === id)?.name ?? id;

// Anomalies: team burn yesterday vs trailing; per-site bandwidth yesterday vs prior 7 days.
const last = daily.at(-1)!;
const burn = burnJump(last.date, last.credits, daily.slice(-8, -1).map((d) => d.credits));
const dayMs = (iso: string) => Date.parse(iso + "T00:00:00Z");
const days = daily.slice(-8).map((d) => d.date);
const perDay = await Promise.all(days.map((d) => nf.bandwidthBySite(acct.id, dayMs(d), dayMs(d) + 86_400_000 - 1)));
const traffic = sites
  .map((s) => {
    const series = perDay.map((rows) => rows.filter((r) => s.hosts.includes(r.host)).reduce((t, r) => t + r.bytes, 0));
    return bandwidthSpike(s.id, days.at(-1)!, series.at(-1)!, series.slice(0, -1));
  })
  .filter(Boolean);

const r2 = (n: number) => Math.round(n * 100) / 100;
console.log(`Team plan: ${acct.planSlug}, period ${acct.periodStart} -> ${acct.periodEnd}, operational mode: ${acct.inOperationalMode}`);
console.log(`Balance: used ${r2(credits.used)} / ${credits.total}, available ${r2(credits.available)}`);
console.log(`Forecast: ${JSON.stringify({ ...f, ...(("daysLeft" in f) ? { daysLeft: r2(f.daysLeft), burnPerDay: r2(f.burnPerDay) } : {}) })}`);
console.log(`Reconcile: meters sum ${r2(meterSum)} vs used ${r2(credits.used)}; history period days ${periodDays.length} sum ${r2(histSum)} -> today so far ${r2(credits.used - histSum)}`);
console.log(`By meter (period): ${JSON.stringify(Object.fromEntries(Object.entries(meters).map(([k, v]) => [k, r2(v * 1000) / 1000])))}`);
console.log(`Attribution: total ${r2(a.teamTotal)}, attributed ${a.attributedTotal.toFixed(4)}, unattributed ${a.unattributed.toFixed(4)}, residual ${a.residual.toFixed(4)}; bandwidth bytes on hosts not matched to a site: ${bwUnmatched}`);
for (const p of a.projects.slice(0, 5))
  console.log(`  ${name(p.projectId).padEnd(28)} ${p.attributed.toFixed(4).padStart(9)} cr  share ${(p.share * 100).toFixed(1)}%  deploys ${p.deployCredits}  bw ${p.bandwidthCredits?.toFixed(4)}`);
console.log(`Anomalies: burn ${JSON.stringify(burn)}; traffic ${JSON.stringify(traffic)}`);
