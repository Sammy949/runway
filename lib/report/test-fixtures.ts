// Test fixture shaped like a real quiet team on 12 Dec 2026: near-zero days, then deploy days,
// Netlify's per-meter history ending yesterday, and two production deploys today that only the
// live balance and the deploy list know about. Names contain digits on purpose.
import { buildReport, type Report } from "./build.ts";
import type { Anomaly } from "../domain/anomalies.ts";

export const QUIET_NOW = Date.parse("2026-12-12T22:30:00Z");

export function quietTeamReport(anomalies: Anomaly[] = []): Report {
  const quiet = (date: string, c = 0.02) => ({ date, total: c, byMeter: { compute: c }, live: false });
  const deployDay = (date: string, n: number, compute: number) => ({ date, total: n * 15 + compute, byMeter: { deploys: n * 15, compute }, live: false });
  return buildReport({
    team: { name: "Dana42's team", plan: "credit-free", sample: false, slug: "dana42" },
    now: QUIET_NOW,
    balance: { used: 126.09, available: 173.91, total: 300 },
    period: { start: "2026-12-03T08:00:00Z", end: "2027-01-03T08:00:00Z" },
    operationalMode: false,
    teamDaily: [
      quiet("2026-12-03"), quiet("2026-12-04"), quiet("2026-12-05"), quiet("2026-12-06"), quiet("2026-12-07", 0.03),
      deployDay("2026-12-08", 2, 2.11), quiet("2026-12-09", 1.02), quiet("2026-12-10", 2.8), deployDay("2026-12-11", 3, 6.61),
      { date: "2026-12-12", total: 38.4, byMeter: {}, live: true },
    ],
    projects: [
      { id: "1", name: "runway-for-netlify", url: null },
      { id: "2", name: "lakeside-blog", url: null },
      { id: "3", name: "phone15-demo01", url: null },
    ],
    projectDaily: [
      { projectId: "1", date: "2026-12-08", deploys: 2, bandwidthBytes: 4e6 },
      { projectId: "1", date: "2026-12-11", deploys: 3, bandwidthBytes: 5e6 },
      { projectId: "1", date: "2026-12-12", deploys: 2, bandwidthBytes: 3e6 },
      { projectId: "2", date: "2026-12-10", deploys: 0, bandwidthBytes: 9e6 },
      { projectId: "3", date: "2026-12-10", deploys: 0, bandwidthBytes: 2e6 },
    ],
    anomalies,
    lastSnapshotAt: "2026-12-12T22:09:58Z",
  });
}
