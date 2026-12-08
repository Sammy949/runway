import { expect, test } from "bun:test";
import { buildReport } from "./build.ts";
import { demoReport } from "./demo.ts";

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
