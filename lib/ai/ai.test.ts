import { describe, expect, test } from "bun:test";
import { demoReport } from "../report/demo.ts";
import { buildReport } from "../report/build.ts";
import { buildFindings } from "./findings.ts";
import { check, numbersIn, tidy } from "./validate.ts";
import { templateSummary } from "./template.ts";
import { inputHash, summarize } from "./summary.ts";
import { fixtureLlm, llmFromEnv, type Llm } from "./llm.ts";

const NOW = Date.parse("2026-12-10T09:00:00Z");
const demo = demoReport(NOW);
const f = buildFindings(demo);
const fake = (text: string | Error): Llm => ({ provider: "test", model: "test-model", complete: async () => { if (text instanceof Error) throw text; return text; } });

describe("findings", () => {
  test("sample team: runs out, with top project and overnight findings", () => {
    expect(f.status).toBe("runs_out");
    expect(f.days_left).toBe("6.8");
    expect(f.top_project?.name).toBe("Marketing Site");
    expect(f.overnight.length).toBe(3);
  });
});

describe("validator", () => {
  test("numbers are parsed with thousands separators", () => {
    expect(numbersIn("250,000 requests, 2.5 days, 40%")).toEqual([250000, 2.5, 40]);
  });
  test("accepts text that only uses input numbers", () => {
    const t = `Sites pause around ${f.pause_date} at ${f.credits_per_day} credits a day. ${f.top_project!.name} used ${f.top_project!.credits} credits. Check Side Project's traffic.`;
    expect(check(t, f)).toEqual({ ok: true });
  });
  test("rejects a rounded or invented number", () => {
    const v = check("Sites pause in about 41 days.", f);
    expect(v.ok).toBe(false);
    if (!v.ok) expect(v.reason).toContain("41");
  });
  test("rejects long text", () => {
    expect(check(Array(80).fill("word").join(" "), f).ok).toBe(false);
  });
  test("tidy strips markdown and em dashes", () => {
    expect(tidy("**Heads up** — sites pause soon.")).toBe("Heads up, sites pause soon.");
  });
});

describe("template", () => {
  test("the fallback passes its own validator (sample team)", () => {
    expect(check(templateSummary(f), f)).toEqual({ ok: true });
  });
  test("the fallback passes for a team whose credits reset first", () => {
    const r = buildReport({
      team: { name: "Quiet", plan: null, sample: false }, now: NOW,
      balance: { used: 16, available: 284, total: 300 },
      period: { start: "2026-12-03T08:00:00Z", end: "2027-01-03T08:00:00Z" }, operationalMode: false,
      teamDaily: [{ date: "2026-12-08", total: 0.4, byMeter: { requests: 0.4 }, live: false }, { date: "2026-12-09", total: 0.5, byMeter: { requests: 0.5 }, live: false }],
      projects: [{ id: "a", name: "Docs", url: null }],
      projectDaily: [{ projectId: "a", date: "2026-12-08", deploys: 1, bandwidthBytes: 1e6 }],
      anomalies: [], lastSnapshotAt: null,
    });
    const qf = buildFindings(r);
    expect(qf.status).toBe("resets_first");
    const t = templateSummary(qf);
    expect(t).toContain("last until the reset");
    expect(check(t, qf)).toEqual({ ok: true });
  });
});

describe("summarize", () => {
  test("valid model text is used", async () => {
    const s = await summarize(f, fake(`Side Project is the one to watch. Sites pause around ${f.pause_date}. Check its logs today.`));
    expect(s.source).toBe("ai");
    expect(s.model).toBe("test-model");
  });
  test("an invented number falls back to the template", async () => {
    const s = await summarize(f, fake("Sites pause in 3 days. Cut 40 deploys."));
    expect(s.source).toBe("template");
    expect(s.reason).toContain("numbers not in the input");
    expect(s.text).toBe(templateSummary(f));
  });
  test("a provider error falls back to the template", async () => {
    const s = await summarize(f, fake(new Error("AI 403: free_direct_disabled")));
    expect(s.source).toBe("template");
    expect(s.reason).toContain("403");
  });
  test("no provider configured uses the template", async () => {
    expect((await summarize(f, null)).source).toBe("template");
  });
  test("fixture provider passes validation offline", async () => {
    const s = await summarize(f, fixtureLlm());
    expect(s.source).toBe("ai");
    expect(s.model).toBe("fixture");
  });
  test("cache hash is stable and depends on the model", () => {
    expect(inputHash(f, "a")).toBe(inputHash(buildFindings(demoReport(NOW)), "a"));
    expect(inputHash(f, "a")).not.toBe(inputHash(f, "b"));
  });
});

describe("provider config", () => {
  test("off, or no gateway variables, means no model", () => {
    expect(llmFromEnv({ RUNWAY_AI_PROVIDER: "off", NETLIFY_AI_GATEWAY_URL: "https://x", NETLIFY_AI_GATEWAY_KEY: "k" })).toBeNull();
    expect(llmFromEnv({})).toBeNull();
  });
  test("a personal ANTHROPIC_API_KEY alone is never used", () => {
    expect(llmFromEnv({ ANTHROPIC_API_KEY: "personal", ANTHROPIC_BASE_URL: "https://api.anthropic.com" })).toBeNull();
  });
  test("anthropic through the gateway: request shape and text", async () => {
    let seen: { url: string; init: RequestInit } | null = null;
    const fetchMock = (async (url: string, init: RequestInit) => { seen = { url, init }; return Response.json({ content: [{ type: "text", text: "hello" }] }); }) as unknown as typeof fetch;
    const llm = llmFromEnv({ NETLIFY_AI_GATEWAY_URL: "https://gw.example/.netlify/ai/", NETLIFY_AI_GATEWAY_KEY: "k1" }, fetchMock)!;
    expect(llm.model).toBe("claude-haiku-5-5");
    expect(await llm.complete("sys", "user")).toBe("hello");
    expect(seen!.url).toBe("https://gw.example/.netlify/ai/v1/messages");
    expect((seen!.init.headers as Record<string, string>)["x-api-key"]).toBe("k1");
    expect(JSON.parse(String(seen!.init.body)).system).toBe("sys");
    expect(JSON.parse(String(seen!.init.body)).thinking).toEqual({ type: "disabled" });
    expect(JSON.parse(String(seen!.init.body)).temperature).toBeUndefined();
  });
  test("openai-compatible provider with explicit endpoint", async () => {
    let url = "";
    const fetchMock = (async (u: string) => { url = u; return Response.json({ choices: [{ message: { content: "hi" } }] }); }) as unknown as typeof fetch;
    const llm = llmFromEnv({ RUNWAY_AI_PROVIDER: "openai", RUNWAY_AI_BASE_URL: "https://api.groq.com/openai", RUNWAY_AI_API_KEY: "g", RUNWAY_AI_MODEL: "some-model" }, fetchMock)!;
    expect(await llm.complete("s", "u")).toBe("hi");
    expect(url).toBe("https://api.groq.com/openai/v1/chat/completions");
    expect(llm.model).toBe("some-model");
  });
  test("provider errors carry the status and code, not the key", async () => {
    const fetchMock = (async () => Response.json({ error: { code: "free_direct_disabled" } }, { status: 403 })) as unknown as typeof fetch;
    const llm = llmFromEnv({ NETLIFY_AI_GATEWAY_URL: "https://gw", NETLIFY_AI_GATEWAY_KEY: "secret-key" }, fetchMock)!;
    await expect(llm.complete("s", "u")).rejects.toThrow("AI 403: free_direct_disabled");
    await expect(llm.complete("s", "u")).rejects.not.toThrow("secret-key");
  });
});

describe("checks shown on the page", () => {
  const { checksFor, fallbackReason } = require("./checks.ts") as typeof import("./checks.ts");
  test("each number in the note is paired with the fact it came from, once", () => {
    const t = `Sites pause in ${f.days_left} days. ${f.top_project!.name} used ${f.top_project!.credits} credits, ${f.days_left} again.`;
    const c = checksFor(t, f);
    expect(c.map((x) => x.value)).toEqual([f.days_left!, f.top_project!.credits]);
    expect(c[0]).toEqual({ value: f.days_left!, fact: "Days left", ok: true });
    expect(c[1].fact).toBe("Marketing Site, credits");
  });
  test("dates are checked whole", () => {
    const c = checksFor(`Sites pause around ${f.pause_date}.`, f);
    expect(c).toEqual([{ value: f.pause_date!, fact: "Pause date", ok: true }]);
  });
  test("a number not in the facts is marked, not hidden", () => {
    expect(checksFor("It used 12345 credits.", f)).toEqual([{ value: "12345", fact: "Not in Runway's facts", ok: false }]);
  });
  test("fallback reasons are plain and name the bad number", () => {
    expect(fallbackReason("rejected: numbers not in the input: 12.5")).toContain("(12.5)");
    expect(fallbackReason("AI 403: free_direct_disabled")).toContain("couldn't be reached");
    expect(fallbackReason(null)).toBe("Runway wrote this note from its own numbers.");
  });
});
