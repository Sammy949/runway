// Netlify's over-limit flags versus the team's real balance. Deterministic: the flags and the balance decide.
// The most common complaint on Netlify's forums (Jul-Sep 2026) is a team that stays paused or deploy-blocked
// while it has credits, typically after a reset or a top-up. Support clears the flag by hand.

export type LimitFlags = { usagesExceeded: unknown[]; sitesWithUsageExceeded: unknown[]; limitsExceeded: unknown[]; seenAt: string | null };

export type LimitStatus =
  | { kind: "clear" }
  | { kind: "operational" } // sites live, production deploys paused (Netlify's operational credits)
  | { kind: "over_limit"; flags: LimitFlags } // flagged and genuinely out of credits
  | { kind: "stuck"; flags: LimitFlags; available: number }; // flagged while credits remain

export const flagCount = (f: LimitFlags) => f.usagesExceeded.length + f.sitesWithUsageExceeded.length + f.limitsExceeded.length;

export function limitStatus(flags: LimitFlags | null, available: number, operationalMode: boolean): LimitStatus {
  if (flags && flagCount(flags) > 0) return available > 0 ? { kind: "stuck", flags, available } : { kind: "over_limit", flags };
  return operationalMode ? { kind: "operational" } : { kind: "clear" };
}

/** Site ids named in sites_with_usage_exceeded, whatever shape Netlify uses (ids, or objects with an id). */
export function flaggedSiteIds(f: LimitFlags): string[] {
  return f.sitesWithUsageExceeded
    .map((s) => (typeof s === "string" ? s : s && typeof s === "object" ? (s as Record<string, unknown>).site_id ?? (s as Record<string, unknown>).id : null))
    .filter((v): v is string => typeof v === "string");
}

export type SupportInput = {
  teamName: string; teamSlug: string | null; available: number; total: number; periodStart: string; checkedAt: string; flags: LimitFlags;
};

/** A message the user can paste into a Netlify support ticket. Facts only, no guesses about cause. */
export function supportMessage(i: SupportInput): string {
  const day = (iso: string) => iso.slice(0, 10);
  const json = (v: unknown[]) => (v.length ? JSON.stringify(v) : "[]");
  return [
    "Hi Netlify support,",
    "",
    `Our team "${i.teamName}"${i.teamSlug ? ` (slug: ${i.teamSlug})` : ""} is still marked as over its usage limit, but it has ${Math.round(i.available)} of ${Math.round(i.total)} credits left in the current period, which started ${day(i.periodStart)}.`,
    "",
    `Account API fields as of ${i.checkedAt.slice(0, 16).replace("T", " ")} UTC:`,
    `usages_exceeded: ${json(i.flags.usagesExceeded)}`,
    `sites_with_usage_exceeded: ${json(i.flags.sitesWithUsageExceeded)}`,
    `configurable_limits_exceeded: ${json(i.flags.limitsExceeded)}`,
    ...(i.flags.seenAt ? ["", `We first saw these flags on ${day(i.flags.seenAt)}.`] : []),
    "",
    "Could you clear the flag so our sites and production deploys run normally again? Thank you.",
  ].join("\n");
}
