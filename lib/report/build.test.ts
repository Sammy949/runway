import { expect, test } from "bun:test";
import { buildReport } from "./build.ts";
import { demoReport } from "./demo.ts";
import { QUIET_NOW, quietTeamReport } from "./test-fixtures.ts";

const base = {
  team: { name: "T", plan: null, sample: false }, now: Date.parse("2026-12-08T12:00:00Z"),
  period: { start: "2026-12-03T08:00:00Z", end: "2027-01-03T08:00:00Z" }, operationalMode: false,
  projects: [{ id: "a", name: "A", url: null }], anomalies: [], lastSnapshotAt: null,
  teamDaily: [{ date: "2026-12-07", total: 1, byMeter: { requests: 1 }, live: false }],
};

test("shares never exceed 100% when billing lags a fresh deploy", () => {
  const r = buildReport({ ...base, balance: { used: 16, available: 284, total: 300 },
    projectDaily: [{ projectId: "a", date: "2026-12-08", deploys: 2, bandwidthBytes: 0 }] });
  expect(r.projects[0].credits).toBe(30);
  expect(r.projects[0].share).toBeLessThanOrEqual(1);
});

test("sample team adds up: projects + team-wide == used, and it pauses before reset", () => {
  const r = demoReport(Date.parse("2026-12-09T07:00:00Z"));
  const sum = r.projects.reduce((s, p) => s + p.credits, 0) + r.unattributed.credits;
  expect(sum).toBeCloseTo(r.balance.used, 6);
  expect(r.forecast.kind).toBe("runs_out");
  expect(r.anomalies.map((a) => a.kind).sort()).toEqual(["bot_spike", "burn_jump", "traffic_spike"]);
});

test("overnight shows only the latest day's findings, named by day when it isn't yesterday", () => {
  const day = (k: number) => new Date(base.now - k * 86_400_000).toISOString().slice(0, 10);
  const jump = (k: number, credits: number) => ({ kind: "burn_jump" as const, day: day(k), severity: "warn" as const, evidence: { credits, trailing_median: 0.05, ratio: 3 } });
  const fresh = buildReport({ ...base, balance: { used: 16, available: 284, total: 300 }, projectDaily: [], anomalies: [jump(1, 2.8), jump(2, 1.02)] });
  expect(fresh.anomalies.map((a) => a.text)).toEqual(["Your team used 2.80 credits yesterday, 2.8x a normal day."]);
  const stale = buildReport({ ...base, balance: { used: 16, available: 284, total: 300 }, projectDaily: [], anomalies: [jump(2, 1.02), jump(3, 0.5)] });
  expect(stale.anomalies).toHaveLength(1);
  expect(stale.anomalies[0].text).not.toContain("yesterday");
  expect(stale.anomalies[0].text).toMatch(/1\.02 credits on \w{3} \d{1,2} \w{3}/);
});

test("request history counts stored days, skips today, and never pads days before collection with zeros", () => {
  const r = buildReport({ ...base, balance: { used: 1, available: 299, total: 300 }, projectDaily: [], requestDaily: [
    { projectId: "a", date: "2026-12-05", requests: 10 }, { projectId: "a", date: "2026-12-06", requests: 0 },
    { projectId: "a", date: "2026-12-07", requests: 30 }, { projectId: "a", date: "2026-12-08", requests: 99 },
  ] });
  expect(r.requests.days).toBe(3);
  expect(r.requests.since).toBe("2026-12-05");
  expect(r.requests.dates).toEqual(["2026-12-05", "2026-12-06", "2026-12-07"]);
  expect(r.requests.rows).toEqual([{ id: "a", name: "A", daily: [10, 0, 30], latest: 30 }]);
  const none = buildReport({ ...base, balance: { used: 1, available: 299, total: 300 }, projectDaily: [] });
  expect(none.requests).toEqual({ days: 0, since: null, dates: [], rows: [] });
});

test("today's deploys: counted per project and in the share, labelled as not yet split by meter", () => {
  const r = quietTeamReport();
  const top = r.projects[0];
  expect(r.metersThrough).toBe("2026-12-11");
  expect(r.meters.deploys).toBe(75); // 5 deploys Netlify has split by meter
  expect(top.deploys).toBe(7); // the deploy list also has today's 2
  expect(top.deploysNotItemised).toBe(2);
  // Same basis for credits and share: the live balance, which already includes today.
  expect(top.share).toBeCloseTo(top.credits / r.balance.used, 9);
  const metered = Object.values(r.meters).reduce((a, b) => a + (b ?? 0), 0);
  expect(r.notInMeters).toBeCloseTo(r.balance.used - metered, 9);
  const sum = r.projects.reduce((s, p) => s + p.credits, 0) + r.unattributed.credits;
  expect(sum).toBeCloseTo(r.balance.used, 6);
});

test("a near-zero normal day is floored at 1 credit; past 20x the note says the numbers", () => {
  const yesterday = new Date(QUIET_NOW - 86_400_000).toISOString().slice(0, 10);
  const jump = (credits: number, median: number) => [{ kind: "burn_jump" as const, day: yesterday, severity: "high" as const, evidence: { credits, trailing_median: median, ratio: credits / median } }];
  expect(quietTeamReport(jump(51.61, 0.05)).anomalies[0].text).toBe("Your team used 51.6 credits yesterday; most days use under 1.");
  expect(quietTeamReport(jump(12, 0.05)).anomalies[0].text).toBe("Your team used 12.0 credits yesterday, 12.0x a normal day.");
  expect(quietTeamReport(jump(90, 3)).anomalies[0].text).toBe("Your team used 90.0 credits yesterday; most days use about 3.00.");
});
