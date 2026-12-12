import { describe, expect, test } from "bun:test";
import { alertEmail, alertsFor, unsent } from "./alerts.ts";
import { buildReport, type ReportInput } from "../report/build.ts";
import { isEmail, mailerFromEnv, maskEmail } from "../server/mail.ts";

const now = Date.parse("2026-12-11T12:00:00Z");
const days = (n: number, total: number) =>
  Array.from({ length: n }, (_, i) => ({ date: new Date(now - (n - i) * 86_400_000).toISOString().slice(0, 10), total, byMeter: {}, live: false }));
const base: ReportInput = {
  team: { name: "Acme", plan: null, sample: false, slug: "acme" }, now,
  balance: { used: 200, available: 100, total: 300 }, period: { start: "2026-12-03T08:00:00Z", end: "2027-01-03T08:00:00Z" }, operationalMode: false,
  teamDaily: days(10, 2), projects: [{ id: "1", name: "Docs", url: null, netlifyId: "site-9" }], projectDaily: [], anomalies: [], lastSnapshotAt: "2026-12-11T09:00:00Z",
};
const links = { report: "https://runway.test/report", unsubscribe: "https://runway.test/api/alerts/unsubscribe?t=1&s=x" };

describe("which alerts", () => {
  test("a calm team gets none", () => {
    expect(alertsFor(buildReport(base))).toEqual([]);
  });
  test("under 7 days of credits: the 7-day alert, keyed to the period", () => {
    const a = alertsFor(buildReport({ ...base, teamDaily: days(10, 20) })); // 100 left at 20/day = 5 days
    expect(a.map((x) => x.key)).toEqual(["runway7:2026-12-03"]);
    expect(a[0].line).toContain("run out Wed 16 Dec, in 5 days");
  });
  test("under 3 days: the 3-day alert, which also marks the 7-day one as sent", () => {
    const [a] = alertsFor(buildReport({ ...base, teamDaily: days(10, 50) })); // 2 days
    expect(a.key).toBe("runway3:2026-12-03");
    expect(a.alsoMarks).toEqual(["runway7:2026-12-03"]);
  });
  test("stuck flag and spikes come through; already-sent keys are dropped", () => {
    const r = buildReport({
      ...base,
      limitFlags: { usagesExceeded: [{ usage_type: "credits" }], sitesWithUsageExceeded: [], limitsExceeded: [], seenAt: "2026-12-10T05:00:00Z" },
      anomalies: [{ kind: "traffic_spike", projectId: "1", day: "2026-12-10", severity: "high", evidence: { bandwidth_bytes: 5 * 2 ** 30, ratio: 61 } }],
    });
    const a = alertsFor(r);
    expect(a.map((x) => x.key)).toEqual(["stuck:2026-12-10", "spike:traffic_spike:1:2026-12-10"]);
    expect(a[0].line).toContain("100 of 300 credits left");
    expect(unsent(a, new Set(["stuck:2026-12-10"])).map((x) => x.kind)).toEqual(["spike"]);
  });
});

describe("the email", () => {
  test("subject names the pause date; body has facts, links and the support message when stuck", () => {
    const r = buildReport({ ...base, teamDaily: days(10, 20) });
    r.summary = { text: "Credits run out Wed 16 Dec.", source: "ai", model: "m" };
    const e = alertEmail(r, alertsFor(r), links);
    expect(e.subject).toBe("Acme: sites pause Wed 16 Dec");
    expect(e.text).toContain("- At 20.0 credits a day");
    expect(e.text).toContain("Open the report: https://runway.test/report");
    expect(e.text).toContain("Turn alerts off: https://runway.test/api/alerts/unsubscribe");
    expect(e.html).toContain('href="https://runway.test/api/alerts/unsubscribe?t=1&amp;s=x"');
    expect(e.text).not.toContain("support message");
  });
  test("html escapes names", () => {
    const r = buildReport({ ...base, team: { ...base.team, name: "<b>A&B</b>" } });
    expect(alertEmail(r, [], links, true).html).toContain("&lt;b&gt;A&amp;B&lt;/b&gt;");
  });
});

describe("mail adapter", () => {
  test("no key: logs instead of sending", async () => {
    const m = mailerFromEnv({});
    expect(m.name).toBe("log");
    expect((await m.send({ to: "a@b.co", subject: "s", text: "t", html: "h" })).id).toBeNull();
  });
  test("resend: posts the message with the idempotency key and returns the id", async () => {
    let seen: { url: string; init: RequestInit } | null = null;
    const fake = (async (url: string, init: RequestInit) => { seen = { url, init }; return new Response('{"id":"abc"}'); }) as unknown as typeof fetch;
    const m = mailerFromEnv({ RESEND_API_KEY: "k" }, fake);
    const r = await m.send({ to: "a@b.co", subject: "s", text: "t", html: "h", idempotencyKey: "x" });
    expect(r.id).toBe("abc");
    expect(seen!.url).toBe("https://api.resend.com/emails");
    expect((seen!.init.headers as Record<string, string>)["Idempotency-Key"]).toBe("x");
    expect(JSON.parse(String(seen!.init.body))).toMatchObject({ from: "Runway <onboarding@resend.dev>", to: ["a@b.co"] });
  });
  test("resend errors carry the provider's message", async () => {
    const fake = (async () => new Response('{"message":"You can only send testing emails to your own email address"}', { status: 403 })) as unknown as typeof fetch;
    await expect(mailerFromEnv({ RESEND_API_KEY: "k" }, fake).send({ to: "a@b.co", subject: "s", text: "t", html: "h" })).rejects.toThrow("Resend 403: {\"message\":\"You can only");
  });
  test("email check and masking", () => {
    expect(isEmail("x@y.io")).toBe(true);
    expect(isEmail("x@y")).toBe(false);
    expect(isEmail("a@b.co, c@d.co")).toBe(false);
    expect(maskEmail("samuel@example.com")).toBe("s***@example.com");
  });
});
