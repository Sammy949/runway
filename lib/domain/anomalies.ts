// Deterministic anomaly rules. Each verdict carries the numbers that triggered it.
// Floors stop tiny teams (fractions of a credit a day) from alerting on noise.

import { isBillableDeploy, type DeployLike } from "./credits.ts";

export const RULES = {
  trailingDays: 7,
  trafficFactor: 5, // per-project bandwidth or requests vs trailing median
  minRequests: 10_000,
  minBandwidthBytes: 250 * 2 ** 20, // 250 MiB in a day (~4.9 credits)
  deployLoopCount: 6, // billable prod deploys within deployLoopWindowMin
  deployLoopWindowMin: 60,
  deployDailyFactor: 3,
  minDeploysForDailyRule: 4,
  burnFactor: 2,
  minBurnCredits: 1, // team credits in a day
  aiFactor: 2,
  minAiCredits: 1,
} as const;

export type Kind = "bot_spike" | "traffic_spike" | "deploy_loop" | "burn_jump" | "ai_jump";
export type Anomaly = { kind: Kind; projectId?: string; day: string; severity: "warn" | "high"; evidence: Record<string, number | string> };

export function median(values: number[]): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** current > factor x median(trailing) and current >= floor. A zero median counts as a spike once the floor is met. */
function spike(current: number, trailing: number[], factor: number, floor: number) {
  const med = median(trailing.slice(-RULES.trailingDays));
  if (med === null || current < floor) return null;
  if (current <= factor * med) return null;
  return { current, median: med, ratio: med > 0 ? current / med : Infinity };
}

const sev = (ratio: number, factor: number): "warn" | "high" => (ratio >= factor * 2 ? "high" : "warn");
const round = (n: number, dp = 2) => (Number.isFinite(n) ? Math.round(n * 10 ** dp) / 10 ** dp : n);

/** Requests per project. Named bot_spike in the handoff; we only claim "automated traffic is likely", the evidence is volume. */
export function requestSpike(projectId: string, day: string, current: number, trailing: number[]): Anomaly | null {
  const s = spike(current, trailing, RULES.trafficFactor, RULES.minRequests);
  return s && { kind: "bot_spike", projectId, day, severity: sev(s.ratio, RULES.trafficFactor), evidence: { requests: s.current, trailing_median: s.median, ratio: round(s.ratio, 1) } };
}

export function bandwidthSpike(projectId: string, day: string, currentBytes: number, trailingBytes: number[]): Anomaly | null {
  const s = spike(currentBytes, trailingBytes, RULES.trafficFactor, RULES.minBandwidthBytes);
  return s && { kind: "traffic_spike", projectId, day, severity: sev(s.ratio, RULES.trafficFactor), evidence: { bandwidth_bytes: s.current, trailing_median_bytes: s.median, ratio: round(s.ratio, 1) } };
}

export function burnJump(day: string, current: number, trailing: number[]): Anomaly | null {
  const s = spike(current, trailing, RULES.burnFactor, RULES.minBurnCredits);
  return s && { kind: "burn_jump", day, severity: sev(s.ratio, RULES.burnFactor), evidence: { credits: round(s.current), trailing_median: round(s.median), ratio: round(s.ratio, 1) } };
}

export function aiJump(day: string, current: number, trailing: number[]): Anomaly | null {
  const s = spike(current, trailing, RULES.aiFactor, RULES.minAiCredits);
  return s && { kind: "ai_jump", day, severity: sev(s.ratio, RULES.aiFactor), evidence: { ai_credits: round(s.current), trailing_median: round(s.median), ratio: round(s.ratio, 1) } };
}

/**
 * Deploy loop: >= deployLoopCount billable deploys inside any deployLoopWindowMin window on `day`,
 * or the day's count > deployDailyFactor x the trailing daily median (with a minimum count).
 */
export function deployLoop(projectId: string, day: string, deploys: DeployLike[], trailingDailyCounts: number[]): Anomaly | null {
  const times = deploys
    .filter((d) => isBillableDeploy(d) && d.created_at.slice(0, 10) === day)
    .map((d) => Date.parse(d.created_at))
    .filter(Number.isFinite)
    .sort((a, b) => a - b);
  const windowMs = RULES.deployLoopWindowMin * 60_000;
  let maxInWindow = 0;
  for (let i = 0, j = 0; j < times.length; j++) {
    while (times[j] - times[i] >= windowMs) i++;
    maxInWindow = Math.max(maxInWindow, j - i + 1);
  }
  const med = median(trailingDailyCounts.slice(-RULES.trailingDays)) ?? 0;
  const burst = maxInWindow >= RULES.deployLoopCount;
  const daily = times.length >= RULES.minDeploysForDailyRule && times.length > RULES.deployDailyFactor * med;
  if (!burst && !daily) return null;
  return {
    kind: "deploy_loop",
    projectId,
    day,
    severity: burst ? "high" : "warn",
    evidence: { deploys_today: times.length, max_in_60_min: maxInWindow, trailing_median: med, credits_today: times.length * 15 },
  };
}
