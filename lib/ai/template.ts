// Deterministic fallback, used whenever the model is off, fails, or says something the validator rejects.
// Same shape as a model note: Runway's opening sentence, then Runway's own sentence about the lead finding.

import type { Findings } from "./findings.ts";
import { noteFacts, openingSentence, runwayRest } from "./note.ts";

export function templateSummary(f: Findings): string {
  const facts = noteFacts(f);
  const rest = facts ? runwayRest(facts) : "";
  return [openingSentence(f), rest].filter(Boolean).join(" ");
}
