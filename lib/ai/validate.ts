// The reducer decides: every number in the model's text must already be in the findings.

import type { Findings } from "./findings.ts";

const NUM = /\d+(?:,\d{3})*(?:\.\d+)?/g;
export const MAX_WORDS = 70; // prompt asks for 60; small slack for counting differences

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

export function check(text: string, findings: Findings): Verdict {
  if (!text) return { ok: false, reason: "empty" };
  const words = text.split(/\s+/).length;
  if (words > MAX_WORDS) return { ok: false, reason: `too long (${words} words)` };
  const allowed = new Set(numbersIn(JSON.stringify(findings)));
  const unknown = numbersIn(text).filter((n) => !allowed.has(n));
  if (unknown.length) return { ok: false, reason: `numbers not in the input: ${[...new Set(unknown)].join(", ")}` };
  return { ok: true };
}
