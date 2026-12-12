// Model proposes, reducer decides. Runway writes the note's first sentence itself; the model writes the rest
// from one lead finding; the validator accepts it or Runway's own note is shown instead.
//
// Prompt v2 (one prompt for the whole note, 45 words) failed 0 of 5 real runs on length, and the model kept
// opening with the team name. v3 moves the structure into code: see note.ts.

import { createHash } from "node:crypto";
import type { Findings } from "./findings.ts";
import type { Llm } from "./llm.ts";
import { labelledNoteFacts, noteFacts, openingSentence } from "./note.ts";
import { templateSummary } from "./template.ts";
import { check, MAX_MODEL_WORDS, tidy, wordCount } from "./validate.ts";

export const PROMPT_VERSION = 3;

export const SYSTEM = `You write part of the morning note for Runway, a tool that forecasts when a Netlify team runs out of credits. When credits run out, every site on the team pauses until the reset. Runway has already written the note's first sentence, about when that happens. You write what comes after it.

The input has "lead", the one thing Runway picked for today: a project and what happened to it, or what it has used this period. "team_overnight", if present, is a team-wide change yesterday. "costs" are what things cost in credits.

Write at most 2 sentences and at most ${MAX_MODEL_WORDS} words in total:
1. What happened, using the lead's facts.
2. One concrete next step the team can take today.

Rules:
- Use only numbers that appear in the input, written exactly as they appear. Put each number next to the thing it counts. Do not round, add, combine or calculate.
- No dates. No greeting. Do not name the team.
- Only production deploys cost credits. Deploy previews and branch deploys are free.
- Plain text only. No markdown, no lists, no dashes.

Example input: {"lead":{"project":"Docs","overnight":["Docs's requests jumped to 80,000 yesterday, against a usual 900. Check its logs for automated traffic."]},"costs":{"credits_per_production_deploy":"15","credits_per_gb_served":"20","credits_per_10000_requests":"2"}}
Example reply: Docs had 80,000 requests yesterday against a usual 900, most likely bots. Block them with a firewall rule today.`;

export type Attempt = { text: string; verdict: string };
export type Summary = {
  text: string; source: "ai" | "template"; model: string | null; reason?: string;
  /** Runway's first sentence, when the model wrote the rest. */
  opening?: string;
  /** Every model reply and what the validator said, for diagnostics. Not stored. */
  attempts?: Attempt[];
};

export function inputHash(f: Findings, model: string | null): string {
  return createHash("sha256").update(JSON.stringify({ v: PROMPT_VERSION, model, f })).digest("hex");
}

/**
 * `names`: names the note may use beyond the findings (team slug, other projects), removed before checking numbers.
 * One retry, for length only: the model is told its word count and the limit. A number that isn't in the
 * facts goes straight to Runway's own note.
 */
export async function summarize(f: Findings, llm: Llm | null, names: string[] = []): Promise<Summary> {
  const attempts: Attempt[] = [];
  const fallback = (reason: string): Summary => ({ text: templateSummary(f), source: "template", model: null, reason, attempts });
  if (!llm) return fallback("ai off");
  const facts = noteFacts(f);
  if (!facts) return fallback("nothing to lead with");
  const allowed = labelledNoteFacts(facts);
  const input = JSON.stringify(facts);
  try {
    let text = tidy(await llm.complete(SYSTEM, input));
    let v = check(text, allowed, names, MAX_MODEL_WORDS);
    attempts.push({ text, verdict: v.ok ? "ok" : v.reason });
    if (!v.ok && v.reason.startsWith("too long")) {
      const retry = `${input}\n\nYour last reply was ${wordCount(text)} words, and the limit is ${MAX_MODEL_WORDS}:\n${text}\nRewrite it in ${MAX_MODEL_WORDS} words or fewer, with the same rules.`;
      text = tidy(await llm.complete(SYSTEM, retry));
      v = check(text, allowed, names, MAX_MODEL_WORDS);
      attempts.push({ text, verdict: v.ok ? "ok" : v.reason });
    }
    if (!v.ok) return fallback(`rejected: ${v.reason}`);
    const opening = openingSentence(f);
    return { text: `${opening} ${text}`, source: "ai", model: llm.model, opening, attempts };
  } catch (e) {
    return fallback(e instanceof Error ? e.message : String(e));
  }
}
