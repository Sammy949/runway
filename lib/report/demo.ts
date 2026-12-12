// The sample team. Synthetic, deterministic, dated relative to "now" so it always looks like this morning.
// Numbers are generated per project and meter, then summed, so the report's totals add up exactly,
// and anomalies come from the same rules real teams get.

import { CREDITS, GIB, bandwidthCredits, requestCredits } from "../domain/credits.ts";
import { bandwidthSpike, burnJump, requestSpike, RULES, type Anomaly } from "../domain/anomalies.ts";
import { buildReport, type Report, type ReportInput } from "./build.ts";

const DAY = 86_400_000;
const utc = (ms: number) => new Date(ms).toISOString().slice(0, 10);

const PROJECTS = [
  { id: "p1", name: "Marketing Site", url: "https://acme-studio.example", deploysEvery: 5, gibPerDay: 0.4, requests: 20_000 },
  { id: "p2", name: "Client Docs", url: "https://docs.acme-studio.example", deploysEvery: 6, gibPerDay: 0.2, requests: 6_000 },
  { id: "p3", name: "Side Project", url: "https://side.acme-studio.example", deploysEvery: 10, gibPerDay: 0.05, requests: 2_000 },
];
const PLAN_CREDITS = 1000; // Personal plan
const PERIOD_DAYS_ELAPSED = 15;
const COMPUTE_PER_DAY = 1.0;
// Overnight bot traffic on Side Project, yesterday (and a smaller start the day before).
const SPIKE = { project: "p3", gib: [1.6, 3.6], requests: [90_000, 250_000] };

// Small deterministic wobble so the history doesn't look ruled.
const wobble = (i: number, k: number) => 1 + 0.12 * Math.sin(i * 1.7 + k * 2.3);

export function demoReport(now = Date.now()): Report {
  const today = utc(now);
  const periodStartMs = Date.parse(`${utc(now - PERIOD_DAYS_ELAPSED * DAY)}T00:00:00Z`);
  const periodEnd = new Date(periodStartMs + 30 * DAY).toISOString();
  const days = Array.from({ length: PERIOD_DAYS_ELAPSED + 1 }, (_, i) => utc(periodStartMs + i * DAY)); // includes today

  const projectDaily: ReportInput["projectDaily"] = [];
  const requestsByProject = new Map<string, number[]>();
  const teamDaily: ReportInput["teamDaily"] = [];

  days.forEach((date, i) => {
    const isToday = date === today;
    const fraction = isToday ? 0.35 : 1; // today so far
    const fromEnd = days.length - 2 - i; // 0 = yesterday, 1 = day before
    let deploys = 0, bw = 0, req = 0;
    for (const [k, p] of PROJECTS.entries()) {
      let gib = p.gibPerDay * wobble(i, k) * fraction;
      let requests = Math.round(p.requests * wobble(i, k + 3) * fraction);
      if (p.id === SPIKE.project && fromEnd >= 0 && fromEnd <= 1) {
        gib = SPIKE.gib[1 - fromEnd];
        requests = SPIKE.requests[1 - fromEnd];
      }
      const n = !isToday && (i + k) % p.deploysEvery === 0 ? 1 : 0;
      const bytes = Math.round(gib * GIB);
      projectDaily.push({ projectId: p.id, date, deploys: n, bandwidthBytes: bytes });
      if (!isToday) requestsByProject.set(p.id, [...(requestsByProject.get(p.id) ?? []), requests]);
      deploys += n * CREDITS.productionDeploy;
      bw += bandwidthCredits(bytes);
      req += requestCredits(requests);
    }
    const compute = COMPUTE_PER_DAY * wobble(i, 7) * fraction;
    const byMeter = { deploys, bandwidth: bw, requests: req, compute, ai: 0 };
    teamDaily.push({ date, total: deploys + bw + req + compute, byMeter, live: isToday });
  });

  const used = teamDaily.reduce((s, d) => s + d.total, 0);

  // Anomalies, from the same rules as real teams.
  const anomalies: Anomaly[] = [];
  const completed = teamDaily.filter((d) => !d.live);
  const yesterday = completed.at(-1)!;
  const b = burnJump(yesterday.date, yesterday.total, completed.slice(-1 - RULES.trailingDays, -1).map((d) => d.total));
  if (b) anomalies.push(b);
  for (const p of PROJECTS) {
    const bytes = projectDaily.filter((d) => d.projectId === p.id && d.date !== today).map((d) => d.bandwidthBytes);
    const t = bandwidthSpike(p.id, yesterday.date, bytes.at(-1)!, bytes.slice(-1 - RULES.trailingDays, -1));
    if (t) anomalies.push(t);
    const reqs = requestsByProject.get(p.id)!;
    const r = requestSpike(p.id, yesterday.date, reqs.at(-1)!, reqs.slice(-1 - RULES.trailingDays, -1));
    if (r) anomalies.push(r);
  }

  return buildReport({
    team: { name: "Acme Studio", plan: "Personal", sample: true },
    now,
    balance: { used, available: PLAN_CREDITS - used, total: PLAN_CREDITS },
    period: { start: new Date(periodStartMs).toISOString(), end: periodEnd },
    operationalMode: false,
    teamDaily,
    projects: PROJECTS.map(({ id, name, url }) => ({ id, name, url })),
    projectDaily,
    anomalies,
    lastSnapshotAt: new Date(now - 2 * 3600_000).toISOString(),
    requestDaily: PROJECTS.flatMap((p) => requestsByProject.get(p.id)!.map((requests, i) => ({ projectId: p.id, date: days[i], requests }))),
  });
}
