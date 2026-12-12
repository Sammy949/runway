// Shows the reducer's work: each number in the note, next to the fact it was checked against.

import type { Findings } from "./findings.ts";
import { numbersIn } from "./validate.ts";

export type Check = { value: string; fact: string; ok: boolean };

const NUM = /\d+(?:,\d{3})*(?:\.\d+)?/g;

function facts(f: Findings): { fact: string; text: string }[] {
  const out: { fact: string; text: string }[] = [];
  const add = (fact: string, text?: string) => text && out.push({ fact, text });
  add("Days left", f.days_left);
  add("Pause date", f.pause_date);
  add("Credits left", f.credits_left);
  add("Credits a day", f.credits_per_day);
  add("Reset date", f.reset_date);
  if (f.top_project) {
    const p = f.top_project;
    add(`${p.name}, credits`, p.credits);
    add(`${p.name}, share of use (%)`, p.share_pct);
    add(`${p.name}, production deploys`, p.production_deploys);
    add(`${p.name}, bandwidth (GB)`, p.bandwidth_gb);
  }
  add("Team-wide credits", f.team_wide_credits);
  for (const o of f.overnight) add(`Overnight, ${o.project ?? "team"}`, o.finding);
  return out;
}

const DATE = /\b(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun) \d{1,2} (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b/g;

/** Every number (or date) in the note, in order, with the first fact that contains it. ok=false means no fact does. */
export function checksFor(text: string, f: Findings): Check[] {
  const list = facts(f);
  const all = list.map((x) => ({ ...x, nums: new Set(numbersIn(x.text)) }));
  const seen = new Set<string>();
  const out: Check[] = [];
  // Dates are checked whole, so "Sat 19 Dec" isn't shown as a bare 19.
  for (const d of text.match(DATE) ?? []) {
    if (seen.has(d)) continue;
    seen.add(d);
    const hit = list.find((x) => x.text.includes(d));
    out.push({ value: d, fact: hit?.fact ?? "Not in Runway's facts", ok: Boolean(hit) });
  }
  for (const raw of text.replace(DATE, " ").match(NUM) ?? []) {
    if (seen.has(raw)) continue;
    seen.add(raw);
    const n = Number(raw.replace(/,/g, ""));
    const hit = all.find((x) => x.nums.has(n));
    out.push({ value: raw, fact: hit?.fact ?? "Not in Runway's facts", ok: Boolean(hit) });
  }
  return out.sort((a, b) => text.indexOf(a.value) - text.indexOf(b.value)); // reading order
}

/** Plain reason for showing Runway's own sentence instead of the model's. */
export function fallbackReason(reason: string | null | undefined): string {
  const r = reason ?? "";
  if (r.startsWith("rejected: numbers not in the input")) return `The model's note used a number Runway couldn't find in your data (${r.split(": ").at(-1)}), so Runway wrote this one itself.`;
  if (r.startsWith("rejected: too long")) return "The model's note was too long, so Runway wrote this one itself.";
  if (r.startsWith("rejected")) return "The model's note didn't pass Runway's check, so Runway wrote this one itself.";
  if (r === "ai off") return "AI is turned off here, so Runway wrote this note itself.";
  if (r === "pending") return "Today's note hasn't been written yet. This one comes straight from Runway's numbers.";
  if (r && r !== "error") return "The model couldn't be reached, so Runway wrote this note itself.";
  return "Runway wrote this note from its own numbers.";
}
