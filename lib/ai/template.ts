// Deterministic fallback, used whenever the model is off, fails, or says something the validator rejects.

import type { Findings } from "./findings.ts";

const NEXT: Record<string, (p: string) => string> = {
  bot_spike: (p) => `Check ${p}'s logs for automated traffic first.`,
  traffic_spike: (p) => `Check ${p} for bots or an unexpectedly heavy file first.`,
  deploy_loop: (p) => `Check the deploy workflow on ${p} first.`,
  burn_jump: () => "Look at yesterday's usage by project first.",
  ai_jump: () => "Look at what is calling AI features first.",
};

export function templateSummary(f: Findings): string {
  const parts: string[] = [];
  if (f.status === "out_of_credits") parts.push(`${f.team} is out of credits, so deploys have stopped until ${f.reset_date}.`);
  else if (f.status === "runs_out") parts.push(`At ${f.credits_per_day} credits a day, sites pause around ${f.pause_date}, before credits reset on ${f.reset_date}.`);
  else if (f.status === "resets_first") parts.push(`At ${f.credits_per_day} credits a day, the ${f.credits_left} credits left last until the reset on ${f.reset_date}.`);
  else if (f.status === "no_burn") parts.push(`No credits used recently, and ${f.credits_left} are left until ${f.reset_date}.`);
  else parts.push("Not enough history yet to forecast.");

  if (f.top_project) parts.push(`${f.top_project.name} has used the most this period, ${f.top_project.credits} credits.`);
  const a = f.overnight[0];
  if (a) parts.push(NEXT[a.kind]?.(a.project ?? "the busiest project") ?? "Look at yesterday's usage first.");
  else if (f.status === "runs_out" && f.top_project) parts.push(`Start with ${f.top_project.name}'s deploys and bandwidth.`);
  return parts.join(" ");
}
