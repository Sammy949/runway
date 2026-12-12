import { describe, expect, test } from "bun:test";
import { demoReport } from "../report/demo.ts";
import { parsePlan, simulate } from "./plan.ts";
import { fixturePlan, planFacts, proposePlan } from "../ai/plan.ts";
import { fixtureLlm } from "../ai/llm.ts";
import { numbersIn } from "../ai/validate.ts";

const r = demoReport(Date.parse("2026-12-10T09:00:00Z"));
const b = r.planBasis!;
const f = planFacts(b, r);
const allowed = new Set(numbersIn(JSON.stringify(f)));
const sum = (xs: number[]) => xs.reduce((a, c) => a + c, 0);

describe("plan basis", () => {
  test("parts add up to the forecast's burn rate (EWMA is linear)", () => {
    const parts = sum(b.projects.map((p) => p.deployCreditsPerDay + p.bandwidthCreditsPerDay + p.requestCreditsPerDay)) + b.meters.requests + b.meters.compute + b.meters.ai;
    expect(parts).toBeCloseTo(b.burnPerDay, 6);
  });
});

describe("simulator", () => {
  const spike = { kind: "cut_bandwidth", project: "Side Project", pct: 85, why: "Block the bots hitting Side Project." };
  test("prices each action from the team's own rates and re-runs the forecast", () => {
    const res = simulate(b, [spike], allowed);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const side = b.projects.find((p) => p.name === "Side Project")!;
    expect(res.actions[0].saves).toBeCloseTo(side.bandwidthCreditsPerDay * 0.85, 6);
    expect(res.newPerDay).toBeCloseTo(b.burnPerDay - res.saves, 6);
    expect(res.lastsDays).toBeCloseTo(b.creditsLeft / res.newPerDay, 6);
  });
  test("deploy cut saves 15 credits per deploy avoided", () => {
    const m = b.projects.find((p) => p.name === "Marketing Site")!;
    const res = simulate(b, [{ kind: "cut_deploys", project: "Marketing Site", to_per_week: 0, why: "Pause production deploys until the reset." }], allowed);
    expect(res.ok && res.actions[0].saves).toBeCloseTo(m.deploysPerDay * 15, 6);
  });
  test.each([
    ["unknown project", { kind: "cut_bandwidth", project: "Nope", pct: 50, why: "x" }, "unknown project"],
    ["pct over 90", { ...spike, pct: 100 }, "5 to 90%"],
    ["deploy target not a cut", { kind: "cut_deploys", project: "Side Project", to_per_week: 5, why: "x" }, "doesn't cut"],
    ["unknown kind", { kind: "delete_site", project: "Side Project", why: "x" }, "unknown kind"],
    ["unknown meter", { kind: "cut_meter", meter: "vibes", pct: 20, why: "x" }, "unknown meter"],
    ["invented number in why", { ...spike, why: "This saves 4321 credits." }, "4321"],
    ["missing why", { ...spike, why: "" }, "no reason"],
  ])("rejects %s", (_n, action, reason) => {
    const res = simulate(b, [action], allowed);
    expect(res.ok).toBe(false);
    expect(!res.ok && res.reason).toContain(reason);
  });
  test("rejects empty, too many and repeated actions", () => {
    expect(simulate(b, [], allowed).ok).toBe(false);
    expect(simulate(b, [spike, spike], allowed).ok).toBe(false);
    expect(simulate(b, Array(5).fill(spike), allowed).ok).toBe(false);
  });
  test("a valid plan that is too small says it doesn't reach the reset", () => {
    const res = simulate(b, [{ kind: "cut_meter", meter: "compute", pct: 5, why: "Cache a little." }], allowed);
    expect(res.ok && res.reachesReset).toBe(false);
  });
  test("drops steps that save next to nothing, but not the whole plan", () => {
    const tiny = { kind: "cut_meter", meter: "compute", pct: 5, why: "Cache a little." }; // ~0.05 of ~1 credit a day
    const res = simulate({ ...b, meters: { ...b.meters, compute: 0.5 } }, [spike, tiny], allowed);
    expect(res.ok && res.actions.map((a) => a.kind)).toEqual(["cut_bandwidth"]);
    expect(simulate({ ...b, meters: { ...b.meters, compute: 0.5 } }, [tiny], allowed).ok).toBe(false);
  });
  test("why may quote the action's own target", () => {
    expect(simulate(b, [{ ...spike, pct: 85, why: "Block bots to cut 85% of its traffic." }], allowed).ok).toBe(true);
  });
});

describe("parse + fixture", () => {
  test("takes the JSON object out of surrounding text", () => {
    expect(parsePlan('Here:\n```json\n{"actions":[{"kind":"x"}]}\n```')?.actions).toHaveLength(1);
    expect(parsePlan("no json")).toBeNull();
    expect(parsePlan('{"plan":[]}')).toBeNull();
  });
  test("offline fixture plan passes the simulator and reaches the reset on the sample", async () => {
    expect(fixturePlan(f).actions.length).toBeGreaterThan(0);
    const out = await proposePlan(b, f, fixtureLlm());
    expect(out.result.ok).toBe(true);
    expect(out.result.ok && out.result.reachesReset).toBe(true);
  });
  test("no model means no plan, never an unchecked one", async () => {
    expect((await proposePlan(b, f, null)).result).toEqual({ ok: false, reason: "ai off" });
  });
});
