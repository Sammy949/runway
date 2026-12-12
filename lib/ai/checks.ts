// Shows the reducer's work: each number in the note, next to the fact it was checked against.

import { allowedNumbers, extractFacts } from "./numbers.ts";
import type { Labelled } from "./validate.ts";

export type Check = { value: string; fact: string; ok: boolean };

/** Every number (or date) in the note, in order, with the first fact that contains it. ok=false means no fact does.
 *  Uses the same extraction as the validator, so the dialog can't disagree with the decision. */
export function checksFor(text: string, facts: Labelled, names: string[]): Check[] {
  const list = facts.map((x) => ({ ...x, nums: allowedNumbers(x.text, names), dates: extractFacts(x.text, names).dates }));
  const { dates, numbers } = extractFacts(text, names);
  const seen = new Set<string>();
  const out: Check[] = [];
  for (const d of dates) {
    if (seen.has(d)) continue;
    seen.add(d);
    const hit = list.find((x) => x.dates.includes(d));
    out.push({ value: d, fact: hit?.fact ?? "Not in Runway's facts", ok: Boolean(hit) });
  }
  for (const n of numbers) {
    if (seen.has(n.raw)) continue;
    seen.add(n.raw);
    const hit = list.find((x) => x.nums.has(n.value));
    out.push({ value: n.raw, fact: hit?.fact ?? "Not in Runway's facts", ok: Boolean(hit) });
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
