// Model proposes, reducer decides: the model writes the note, the validator accepts it or the template wins.

import { createHash } from "node:crypto";
import type { Findings } from "./findings.ts";
import type { Llm } from "./llm.ts";
import { templateSummary } from "./template.ts";
import { check, tidy } from "./validate.ts";

export const PROMPT_VERSION = 1;

export const SYSTEM = `You write the morning note for Runway, a tool that forecasts when a Netlify team runs out of credits. When credits run out, every site on the team pauses.
Rules:
- At most 60 words, two or three sentences. Calm and plain, no alarm.
- Name the project that matters most.
- End with one concrete next step.
- Use only numbers and dates that appear in the input, written exactly as they appear there. Do not round, add, convert or calculate. If you would need a number that isn't in the input, leave it out.
- Plain text only. No markdown, no lists, no dashes, no greeting.`;

export type Summary = { text: string; source: "ai" | "template"; model: string | null; reason?: string };

export function inputHash(f: Findings, model: string | null): string {
  return createHash("sha256").update(JSON.stringify({ v: PROMPT_VERSION, model, f })).digest("hex");
}

export async function summarize(f: Findings, llm: Llm | null): Promise<Summary> {
  const fallback = (reason: string): Summary => ({ text: templateSummary(f), source: "template", model: null, reason });
  if (!llm) return fallback("ai off");
  try {
    const text = tidy(await llm.complete(SYSTEM, JSON.stringify(f)));
    const v = check(text, f);
    if (!v.ok) return fallback(`rejected: ${v.reason}`);
    return { text, source: "ai", model: llm.model };
  } catch (e) {
    return fallback(e instanceof Error ? e.message : String(e));
  }
}
