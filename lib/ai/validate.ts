// The reducer decides: every number and date in the model's text must already be in the findings.

import { allowedNumbers, extractFacts, NUM } from "./numbers.ts";

/** The model writes everything after Runway's first sentence, in at most this many words. */
export const MAX_MODEL_WORDS = 30;

/** Every number in a string, names not removed. Kept for the plan facts, which check their own way. */
export function numbersIn(s: string): number[] {
  return (s.match(NUM) ?? []).map((x) => Number(x.replace(/,/g, "")));
}

/** Deterministic cleanup before checking: no markdown, no em/en dashes (house style), single spaces. */
export function tidy(text: string): string {
  return text
    .replace(/[*_`#]/g, "")
    .replace(/\s*[—–]\s*/g, ", ")
    .replace(/\s+/g, " ")
    .trim();
}

export type Verdict = { ok: true } | { ok: false; reason: string };
export type Labelled = { fact: string; text: string }[];

/** Every number and date in `text` must be in one of `facts`. Names are removed first (see numbers.ts).
 *  The check dialog (checks.ts) uses the same facts and extraction, so the two can't disagree. */
export function check(text: string, facts: Labelled, names: string[], maxWords: number): Verdict {
  if (!text) return { ok: false, reason: "empty" };
  const words = wordCount(text);
  if (words > maxWords) return { ok: false, reason: `too long (${words} words)` };
  const factText = facts.map((x) => x.text).join("\n");
  const allowed = allowedNumbers(factText, names);
  const allowedDates = new Set(extractFacts(factText, names).dates);
  const { dates, numbers } = extractFacts(text, names);
  const unknown = [...dates.filter((d) => !allowedDates.has(d)), ...numbers.filter((n) => !allowed.has(n.value)).map((n) => n.raw)];
  if (unknown.length) return { ok: false, reason: `numbers not in the input: ${[...new Set(unknown)].join(", ")}` };
  return { ok: true };
}

export const wordCount = (text: string) => text.split(/\s+/).filter(Boolean).length;
