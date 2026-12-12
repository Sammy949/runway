import { describe, expect, test } from "bun:test";
import { demoReport } from "../report/demo.ts";
import { buildReport } from "../report/build.ts";
import { buildFindings } from "./findings.ts";
import { check, MAX_MODEL_WORDS, numbersIn, tidy, wordCount } from "./validate.ts";
import { labelledNoteFacts, noteFacts, openingSentence, splitNote } from "./note.ts";
import { namesIn } from "./numbers.ts";
import { checksFor, fallbackReason } from "./checks.ts";
import { templateSummary } from "./template.ts";
import { inputHash, summarize } from "./summary.ts";
import { fixtureLlm, llmFromEnv, type Llm } from "./llm.ts";
import { QUIET_NOW as QUIET_NOW_, quietTeamReport } from "../report/test-fixtures.ts";

const NOW = Date.parse("2026-12-10T09:00:00Z");
const demo = demoReport(NOW);
const f = buildFindings(demo);
const fake = (text: string | Error): Llm => ({ provider: "test", model: "test-model", complete: async () => { if (text instanceof Error) throw text; return text; } });
/** Replies in order, recording what the model was sent. */
const script = (...replies: string[]) => {
  const sent: string[] = [];
  const llm: Llm = { provider: "test", model: "test-model", complete: async (_s, user) => { sent.push(user); return replies[sent.length - 1] ?? ""; } };
  return { llm, sent };
};
const sampleFacts = noteFacts(f)!;
const sampleAllowed = labelledNoteFacts(sampleFacts);
const sampleNames = namesIn(f, demo.projects.map((p) => p.name));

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
  test("accepts text that only uses the lead's numbers", () => {
    expect(check("Side Project had 250,000 requests against a usual 1,992. Block the bots today.", sampleAllowed, sampleNames, MAX_MODEL_WORDS)).toEqual({ ok: true });
  });
  test("rejects a rounded or invented number", () => {
    const v = check("Side Project had about 250 thousand requests, 41 times its usual.", sampleAllowed, sampleNames, MAX_MODEL_WORDS);
    expect(v.ok).toBe(false);
    if (!v.ok) expect(v.reason).toContain("41");
  });
  test("rejects totals the model wasn't given (run 4's '30% of the team's 169 credits')", () => {
    const v = check("Marketing Site used 30% of the team's 169 credits.", sampleAllowed, sampleNames, MAX_MODEL_WORDS);
    expect(v).toEqual({ ok: false, reason: "numbers not in the input: 30, 169" });
  });
  test("rejects dates: the date is Runway's sentence", () => {
    expect(check(`Credits run out ${f.pause_date}.`, sampleAllowed, sampleNames, MAX_MODEL_WORDS).ok).toBe(false);
  });
  test("rejects more than 30 words", () => {
    const v = check(Array(31).fill("word").join(" "), sampleAllowed, sampleNames, MAX_MODEL_WORDS);
    expect(v).toEqual({ ok: false, reason: "too long (31 words)" });
  });
  test("tidy strips markdown and em dashes", () => {
    expect(tidy("**Heads up** — sites pause soon.")).toBe("Heads up, sites pause soon.");
  });
});

describe("lead finding and opening", () => {
  test("code picks the project with an overnight finding, not the team-wide jump", () => {
    expect(f.overnight[0].kind).toBe("burn_jump"); // first by severity, but names no cause
    expect(sampleFacts.lead.project).toBe("Side Project");
    expect("overnight" in sampleFacts.lead && sampleFacts.lead.overnight.length).toBe(2);
    expect(JSON.stringify(sampleFacts)).not.toContain("169"); // no team totals, no other projects
    expect(JSON.stringify(sampleFacts)).not.toContain("Marketing Site");
  });
  test("Runway's opening leads with the date, never a greeting or the team name", () => {
    expect(openingSentence(f)).toBe(`Credits run out ${f.pause_date}, ${f.paused_days} days before the reset on ${f.reset_date}.`);
    expect(openingSentence(f)).not.toContain(f.team);
  });
  test("a team-wide jump alone leads with the top project, with the jump as context", () => {
    const yesterday = new Date(QUIET_NOW_ - 86_400_000).toISOString().slice(0, 10);
    const q = buildFindings(quietTeamReport([{ kind: "burn_jump", day: yesterday, severity: "high", evidence: { credits: 51.61, trailing_median: 0.05, ratio: 1032 } }]));
    const n = noteFacts(q)!;
    expect(n.lead).toEqual({ project: "runway-for-netlify", credits: "105", production_deploys: "7", bandwidth_gb: "0.0" });
    expect(n.team_overnight).toBe("Your team used 51.6 credits yesterday; most days use under 1.");
    expect(templateSummary(q)).toEndWith("Deploy less often to production; deploy previews are free.");
  });
});

describe("template", () => {
  test("Runway's own note: opening, then the lead finding (sample team)", () => {
    expect(templateSummary(f)).toBe(`${openingSentence(f)} ${("overnight" in sampleFacts.lead) && sampleFacts.lead.overnight[0]}`);
  });
  test("the fallback for a team whose credits reset first", () => {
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
    expect(templateSummary(qf).startsWith(`Credits last until the reset on ${qf.reset_date}`)).toBe(true);
  });
  test("the target note for the real team's data, word for word", () => {
    const q = buildFindings(quietTeamReport());
    expect(templateSummary(q)).toBe("Credits run out Wed 23 Dec, 11 days before the reset on Sun 3 Jan. Most of the spend is runway-for-netlify: 7 production deploys, 105 credits. Deploy less often to production; deploy previews are free.");
    expect(wordCount(templateSummary(q))).toBeLessThanOrEqual(45);
  });
});

describe("summarize", () => {
  const good = "Side Project had 250,000 requests yesterday against a usual 1,992, most likely bots. Block them with a firewall rule today.";
  test("valid model text follows Runway's opening", async () => {
    const s = await summarize(f, fake(good), sampleNames);
    expect(s.source).toBe("ai");
    expect(s.text).toBe(`${openingSentence(f)} ${good}`);
    expect(s.opening).toBe(openingSentence(f));
    expect(s.attempts).toEqual([{ text: good, verdict: "ok" }]);
  });
  test("the model is sent only the lead facts", async () => {
    const { llm, sent } = script(good);
    await summarize(f, llm, sampleNames);
    expect(JSON.parse(sent[0])).toEqual(sampleFacts);
  });
  test("too long: one retry with the word count, then accepted", async () => {
    const long = Array(40).fill("bots").join(" ");
    const { llm, sent } = script(long, good);
    const s = await summarize(f, llm, sampleNames);
    expect(s.source).toBe("ai");
    expect(sent.length).toBe(2);
    expect(sent[1]).toContain("Your last reply was 40 words, and the limit is 30");
    expect(s.attempts!.map((a) => a.verdict)).toEqual(["too long (40 words)", "ok"]);
  });
  test("too long twice: Runway's own note, no third call", async () => {
    const long = Array(40).fill("bots").join(" ");
    const { llm, sent } = script(long, long, good);
    const s = await summarize(f, llm, sampleNames);
    expect(s.source).toBe("template");
    expect(sent.length).toBe(2);
    expect(s.reason).toBe("rejected: too long (40 words)");
  });
  test("a wrong number goes straight to Runway's note, no retry", async () => {
    const { llm, sent } = script("Side Project had 41 times its usual traffic.", good);
    const s = await summarize(f, llm, sampleNames);
    expect(s.source).toBe("template");
    expect(sent.length).toBe(1);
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
    const s = await summarize(f, fixtureLlm(), sampleNames);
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
  const good = "Side Project had 250,000 requests yesterday against a usual 1,992. Block the bots today.";
  test("a stored note splits into Runway's sentence and the model's part", () => {
    expect(splitNote(`${openingSentence(f)} ${good}`, f)).toEqual({ opening: openingSentence(f), rest: good });
    expect(splitNote(good, f)).toBeNull();
  });
  test("each number in the model's part is paired with the lead fact it came from, once", () => {
    const c = checksFor(`${good} Again 250,000.`, sampleAllowed, sampleNames);
    expect(c.map((x) => x.value)).toEqual(["250,000", "1,992"]);
    expect(c[0]).toEqual({ value: "250,000", fact: "Overnight, Side Project", ok: true });
  });
  test("a number not in the facts is marked, not hidden", () => {
    expect(checksFor("It used 12345 credits.", sampleAllowed, sampleNames)).toEqual([{ value: "12345", fact: "Not in Runway's facts", ok: false }]);
  });
  test("fallback reasons are plain and name the bad number", () => {
    expect(fallbackReason("rejected: numbers not in the input: 12.5")).toContain("(12.5)");
    expect(fallbackReason("AI 403: free_direct_disabled")).toContain("couldn't be reached");
    expect(fallbackReason(null)).toBe("Runway wrote this note from its own numbers.");
  });
});

describe("names with digits: one extraction for the validator and the dialog", () => {
  const q = quietTeamReport();
  const qf = buildFindings(q);
  const facts = labelledNoteFacts(noteFacts(qf)!);
  const names = namesIn(qf, [q.team.slug!, ...q.projects.map((p) => p.name)]);

  test("team and project names aren't numbers to check", () => {
    const t = "Dana42's team: phone15-demo01 is quiet and runway-for-netlify used 105 credits.";
    expect(check(t, facts, names, MAX_MODEL_WORDS)).toEqual({ ok: true });
    expect(checksFor(t, facts, names).map((c) => c.value)).toEqual(["105"]);
  });
  test("a bare 42 taken from a name is rejected by both, not passed by one", () => {
    const t = "That is 42 deploys.";
    expect(check(t, facts, names, MAX_MODEL_WORDS).ok).toBe(false);
    expect(checksFor(t, facts, names)).toEqual([{ value: "42", fact: "Not in Runway's facts", ok: false }]);
  });
  test("validator and dialog agree: ok exactly when every check matched", () => {
    const notes = ["Dana42's team should look at phone15-demo01 and 01 more.", "runway-for-netlify: 7 production deploys, 105 credits.", "It was 30% of 169."];
    for (const n of notes) expect(check(n, facts, names, MAX_MODEL_WORDS).ok).toBe(checksFor(n, facts, names).every((c) => c.ok));
  });
});
