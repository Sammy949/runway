// One way to find the facts in a piece of text, shared by the validator (which decides whether a note is shown)
// and the check dialog (which explains that decision). If they used different rules they could disagree.
//
// Names are removed first: "Dana42's team" or "phone15-demo01" are labels, not numbers to check.

import type { Findings } from "./findings.ts";

export const NUM = /\d+(?:,\d{3})*(?:\.\d+)?/g;
export const DATE = /\b(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun) \d{1,2} (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b/g;

const escapeRe = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Every name the findings carry (team, projects). Callers can add more, such as the team slug or other project names. */
export function namesIn(f: Findings, extra: (string | null | undefined)[] = []): string[] {
  return [f.team, f.top_project?.name, ...f.overnight.map((o) => o.project), ...extra].filter((n): n is string => Boolean(n && /\d/.test(n)));
}

/** Removes names, longest first so "runway-for-netlify" goes before "runway". Only names containing digits matter. */
export function stripNames(text: string, names: string[]): string {
  const list = [...new Set(names)].filter((n) => /\d/.test(n)).sort((a, b) => b.length - a.length);
  if (!list.length) return text;
  return text.replace(new RegExp(list.map(escapeRe).join("|"), "gi"), " ");
}

export type Facts = { dates: string[]; numbers: { raw: string; value: number }[] };

/** Dates whole ("Wed 23 Dec"), then the remaining numbers, in reading order, after removing names. */
export function extractFacts(text: string, names: string[] = []): Facts {
  const t = stripNames(text, names);
  const dates = t.match(DATE) ?? [];
  const numbers = (t.replace(DATE, " ").match(NUM) ?? []).map((raw) => ({ raw, value: Number(raw.replace(/,/g, "")) }));
  return { dates, numbers };
}

/** Numbers a fact text allows. Day numbers inside dates count too, so "23 Dec" can match "Wed 23 Dec". */
export function allowedNumbers(text: string, names: string[] = []): Set<number> {
  return new Set((stripNames(text, names).match(NUM) ?? []).map((x) => Number(x.replace(/,/g, ""))));
}
