import { describe, expect, test } from "bun:test";
import { flaggedSiteIds, limitStatus, supportMessage, type LimitFlags } from "./limits.ts";
import { buildReport } from "../report/build.ts";

const none: LimitFlags = { usagesExceeded: [], sitesWithUsageExceeded: [], limitsExceeded: [], seenAt: null };
// Shape pasted by users on Netlify's forums.
const flagged: LimitFlags = { ...none, usagesExceeded: [{ usage_type: "credits", limit_type: "enforced", exceeded_at: "2026-11-30T10:00:00Z" }], seenAt: "2026-12-03T09:00:00Z" };

describe("limit status", () => {
  test("no flags: clear, or operational when Netlify says deploys are paused", () => {
    expect(limitStatus(none, 100, false).kind).toBe("clear");
    expect(limitStatus(null, 100, false).kind).toBe("clear");
    expect(limitStatus(none, 100, true).kind).toBe("operational");
  });
  test("flagged with credits left is stuck; flagged and empty is a real over-limit", () => {
    expect(limitStatus(flagged, 264, false).kind).toBe("stuck");
    expect(limitStatus(flagged, 0, false).kind).toBe("over_limit");
    expect(limitStatus({ ...none, sitesWithUsageExceeded: ["abc"] }, 5, true).kind).toBe("stuck");
  });
  test("site ids are read from strings or objects", () => {
    expect(flaggedSiteIds({ ...none, sitesWithUsageExceeded: ["a", { site_id: "b" }, { id: "c" }, 7, null] })).toEqual(["a", "b", "c"]);
  });
  test("support message carries the evidence and no guesses", () => {
    const m = supportMessage({ teamName: "Acme", teamSlug: "acme", available: 264.7, total: 300, periodStart: "2026-12-03T08:00:00Z", checkedAt: "2026-12-11T09:30:00Z", flags: flagged });
    expect(m).toContain('"Acme" (slug: acme)');
    expect(m).toContain("265 of 300 credits left");
    expect(m).toContain("started 2026-12-03");
    expect(m).toContain('usages_exceeded: [{"usage_type":"credits"');
    expect(m).toContain("as of 2026-12-11 09:30 UTC");
    expect(m).toContain("first saw these flags on 2026-12-03");
  });
});

describe("report limits", () => {
  const base = {
    team: { name: "T", plan: null, sample: false, slug: "t" }, now: Date.parse("2026-12-11T12:00:00Z"),
    balance: { used: 36, available: 264, total: 300 }, period: { start: "2026-12-03T08:00:00Z", end: "2027-01-03T08:00:00Z" }, operationalMode: false,
    teamDaily: [{ date: "2026-12-10", total: 5, byMeter: {}, live: false }], projects: [{ id: "1", name: "Docs", url: null, netlifyId: "site-9" }],
    projectDaily: [], anomalies: [], lastSnapshotAt: "2026-12-11T09:00:00Z",
  };
  test("stuck team gets a message and flagged sites by name; deploys left from the balance", () => {
    const r = buildReport({ ...base, limitFlags: { ...flagged, sitesWithUsageExceeded: ["site-9", "unknown-site"] } });
    expect(r.limits.kind).toBe("stuck");
    expect(r.limits.flaggedSites).toEqual(["Docs", "unknown-site"]);
    expect(r.limits.message).toContain("264 of 300");
    expect(r.limits.deploysLeft).toBe(17);
  });
  test("clear team has no message", () => {
    const r = buildReport(base);
    expect(r.limits.kind).toBe("clear");
    expect(r.limits.message).toBeNull();
  });
});
