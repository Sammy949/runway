import { describe, expect, test } from "bun:test";
import { bandwidthCredits, billableDeploys, GIB, isBillableDeploy, requestCredits } from "./credits.ts";
import { ewma, forecast, mean } from "./forecast.ts";
import { attribute } from "./attribution.ts";
import { aiJump, bandwidthSpike, burnJump, deployLoop, median, requestSpike } from "./anomalies.ts";

const dep = (created_at: string, over: Partial<{ state: string; context: string; skipped: boolean | null }> = {}) => ({
  state: "ready",
  context: "production",
  skipped: null,
  created_at,
  ...over,
});

describe("deploy credit counting", () => {
  test("only successful, non-skipped production deploys count", () => {
    expect(isBillableDeploy(dep("2026-12-08T10:00:00Z"))).toBe(true);
    expect(isBillableDeploy(dep("2026-12-08T10:00:00Z", { state: "error" }))).toBe(false);
    expect(isBillableDeploy(dep("2026-12-08T10:00:00Z", { skipped: true }))).toBe(false);
    expect(isBillableDeploy(dep("2026-12-08T10:00:00Z", { context: "deploy-preview" }))).toBe(false);
    expect(isBillableDeploy(dep("2026-12-08T10:00:00Z", { context: "branch-deploy" }))).toBe(false);
    expect(isBillableDeploy(dep("2026-12-08T10:00:00Z", { state: "building" }))).toBe(false);
  });
  test("window is [from, to) and compares instants across time zones", () => {
    const from = Date.parse("2026-12-03T00:00:00.000-08:00"); // = 08:00Z
    const ds = [dep("2026-12-03T07:59:59Z"), dep("2026-12-03T08:00:00Z"), dep("2026-12-08T12:00:00Z")];
    expect(billableDeploys(ds, from, Date.parse("2026-12-08T12:00:00Z")).length).toBe(1);
  });
});

describe("meter credits", () => {
  test("bandwidth is billed per GiB", () => {
    expect(bandwidthCredits(GIB)).toBe(20);
    // Real 8 Dec reconciliation: 727,783 bytes in the ranking == 0.000677801 "GB" in billing insights.
    expect(bandwidthCredits(727_783) / 20).toBeCloseTo(0.000677801, 8);
  });
  test("requests: 2 credits per 10k", () => {
    expect(requestCredits(484)).toBeCloseTo(0.0968, 10); // matches billing/credit_usage on 8 Dec
  });
});

describe("forecast", () => {
  const now = Date.parse("2026-12-08T12:00:00Z");
  const reset = "2027-01-03T08:00:00Z";
  const days = (vals: number[]) => vals.map((credits, i) => ({ date: `2026-12-0${i + 1}`, credits }));

  test("ewma of a flat series is that value; mean too", () => {
    expect(ewma([10, 10, 10])).toBe(10);
    expect(mean([10, 10, 10])).toBe(10);
  });
  test("ewma uses only the last 7 days and weights recent days more", () => {
    const e = ewma([1000, 0, 0, 0, 0, 0, 0, 10])!; // the 1000 is outside the window
    expect(e).toBeGreaterThan(0);
    expect(e).toBeLessThan(10);
    expect(ewma([0, 0, 0, 0, 0, 0, 10])!).toBeGreaterThan(mean([0, 0, 0, 0, 0, 0, 10])!);
  });
  test("days left = remaining / burn, pause date before reset", () => {
    const f = forecast(days([30, 30, 30]), 60, now, reset);
    expect(f.kind).toBe("runs_out");
    if (f.kind !== "runs_out") return;
    expect(f.daysLeft).toBe(2);
    expect(f.pauseAt).toBe("2026-12-10T12:00:00.000Z");
  });
  test("resets before running out", () => {
    const f = forecast(days([1, 1, 1]), 280, now, reset);
    expect(f.kind).toBe("resets_first");
  });
  test("history order does not matter", () => {
    const a = forecast(days([1, 5, 9]), 100, now, reset);
    const b = forecast(days([1, 5, 9]).reverse(), 100, now, reset);
    expect(a).toEqual(b);
  });
  test("no history and zero burn", () => {
    expect(forecast([], 100, now, reset).kind).toBe("no_data");
    expect(forecast(days([0, 0]), 100, now, reset).kind).toBe("no_burn");
  });
  test("exhausted balance gives zero days", () => {
    const f = forecast(days([5]), -3, now, reset);
    expect(f.kind === "runs_out" && f.daysLeft).toBe(0);
  });
});

describe("attribution", () => {
  test("residual goes to unattributed; shares are of the team total", () => {
    const a = attribute(100, [
      { projectId: "a", prodDeploys: 2, bandwidthBytes: GIB, requests: null }, // 30 + 20 = 50
      { projectId: "b", prodDeploys: 1, bandwidthBytes: 0, requests: 50_000 }, // 15 + 0 + 10 = 25
    ]);
    expect(a.attributedTotal).toBe(75);
    expect(a.unattributed).toBe(25);
    expect(a.projects[0].projectId).toBe("a");
    expect(a.projects[0].share).toBe(0.5);
    expect(a.projects[1].requestCredits).toBe(10);
    expect(a.projects[0].bandwidthCredits).toBe(20);
    expect(a.projects[0].estimatedShareOfUnattributed + a.projects[1].estimatedShareOfUnattributed).toBeCloseTo(25, 10);
  });
  test("unmeasured stays null, not zero", () => {
    const a = attribute(10, [{ projectId: "a", prodDeploys: 0, bandwidthBytes: null, requests: null }]);
    expect(a.projects[0].bandwidthCredits).toBeNull();
    expect(a.unattributed).toBe(10);
  });
  test("over-count is reported as negative residual, never negative unattributed", () => {
    const a = attribute(10, [{ projectId: "a", prodDeploys: 1, bandwidthBytes: null, requests: null }]);
    expect(a.residual).toBe(-5);
    expect(a.unattributed).toBe(0);
  });
  test("zero team total does not divide by zero", () => {
    const a = attribute(0, [{ projectId: "a", prodDeploys: 0, bandwidthBytes: 0, requests: 0 }]);
    expect(a.projects[0].share).toBe(0);
  });
});

describe("anomalies", () => {
  test("median", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
    expect(median([])).toBeNull();
  });
  test("request spike needs >5x median AND >=10k", () => {
    expect(requestSpike("p", "d", 60_000, [10_000, 11_000, 9_000])?.kind).toBe("bot_spike");
    expect(requestSpike("p", "d", 9_000, [100, 100, 100])).toBeNull(); // under floor
    expect(requestSpike("p", "d", 40_000, [10_000, 10_000])).toBeNull(); // only 4x
    expect(requestSpike("p", "d", 50_000, [])).toBeNull(); // no history
  });
  test("request spike evidence carries the numbers", () => {
    const a = requestSpike("p", "2026-12-08", 60_000, [10_000, 12_000, 11_000])!;
    expect(a.evidence).toEqual({ requests: 60_000, trailing_median: 11_000, ratio: 5.5 });
    expect(a.severity).toBe("warn");
    expect(requestSpike("p", "d", 200_000, [10_000])!.severity).toBe("high");
  });
  test("traffic spike on bandwidth with a zero median", () => {
    const a = bandwidthSpike("p", "d", 300 * 2 ** 20, [0, 0, 0]);
    expect(a?.kind).toBe("traffic_spike");
  });
  test("burn jump respects the 1-credit floor", () => {
    expect(burnJump("d", 0.09, [0.02, 0.03, 0.02])).toBeNull(); // real tiny team: 3x but noise
    expect(burnJump("d", 40, [15, 15, 15])?.evidence.ratio).toBe(2.7);
  });
  test("ai jump", () => {
    expect(aiJump("d", 5, [1, 1, 1])?.kind).toBe("ai_jump");
    expect(aiJump("d", 0.5, [0, 0, 0])).toBeNull();
  });
  test("deploy loop: 6 in 60 minutes", () => {
    const ds = [0, 5, 10, 20, 30, 59].map((m) => dep(`2026-12-08T10:${String(m).padStart(2, "0")}:00Z`));
    const a = deployLoop("p", "2026-12-08", ds, [0, 0, 0]);
    expect(a?.severity).toBe("high");
    expect(a?.evidence.max_in_60_min).toBe(6);
    expect(a?.evidence.credits_today).toBe(90);
  });
  test("deploy loop ignores free deploys and windows of exactly 60 minutes", () => {
    const ds = [0, 10, 20, 30, 40].map((m) => dep(`2026-12-08T10:${String(m).padStart(2, "0")}:00Z`));
    ds.push(dep("2026-12-08T11:00:00Z")); // exactly 60 min after the first: outside the window
    ds.push(dep("2026-12-08T10:45:00Z", { context: "deploy-preview" }));
    expect(deployLoop("p", "2026-12-08", ds, [10, 10, 10])).toBeNull();
  });
  test("deploy loop: daily count > 3x median", () => {
    const ds = [1, 4, 8, 12, 16].map((h) => dep(`2026-12-08T${String(h).padStart(2, "0")}:00:00Z`));
    const a = deployLoop("p", "2026-12-08", ds, [1, 1, 2]);
    expect(a?.severity).toBe("warn");
    expect(deployLoop("p", "2026-12-08", ds.slice(0, 3), [0, 0, 0])).toBeNull(); // below minimum count
  });
});

test("deploy loop drops unparseable timestamps", () => {
  const ds = [0, 1, 2, 3, 4].map((m) => dep(`2026-12-08T10:0${m}:00Z`));
  ds.push(dep("2026-12-08Tgarbage"));
  expect(deployLoop("p", "2026-12-08", ds, [10, 10, 10])).toBeNull();
});
