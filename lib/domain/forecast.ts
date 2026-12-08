// Runway forecast: how long the remaining credits last at the current burn rate.

export type DailyBurn = { date: string; credits: number }; // date = YYYY-MM-DD, one row per completed day

export const EWMA_WINDOW = 7;
const ALPHA = 2 / (EWMA_WINDOW + 1); // 0.25: standard span-based smoothing factor

/** Exponentially weighted mean of the last `window` days, oldest first, seeded with the oldest value. */
export function ewma(values: number[], window = EWMA_WINDOW): number | null {
  const v = values.slice(-window);
  if (v.length === 0) return null;
  let m = v[0];
  for (let i = 1; i < v.length; i++) m = ALPHA * v[i] + (1 - ALPHA) * m;
  return m;
}

export function mean(values: number[], window = EWMA_WINDOW): number | null {
  const v = values.slice(-window);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
}

export type Forecast =
  | { kind: "no_data"; remaining: number }
  | { kind: "no_burn"; remaining: number; burnPerDay: 0; meanPerDay: number; resetsAt: string }
  | {
      kind: "runs_out" | "resets_first";
      remaining: number;
      burnPerDay: number; // EWMA, used for the forecast
      meanPerDay: number; // plain mean, shown alongside
      daysLeft: number;
      pauseAt: string; // ISO; when credits hit zero at this rate (may be after reset for resets_first)
      resetsAt: string;
    };

/**
 * @param history completed days, any order; only the last EWMA_WINDOW days are used
 * @param remaining credits left right now (live balance)
 * @param nowMs current time
 * @param resetsAt ISO time the billing period resets
 */
export function forecast(history: DailyBurn[], remaining: number, nowMs: number, resetsAt: string): Forecast {
  const sorted = [...history].sort((a, b) => a.date.localeCompare(b.date)).map((d) => d.credits);
  const burn = ewma(sorted);
  const avg = mean(sorted);
  if (burn === null || avg === null) return { kind: "no_data", remaining };
  if (burn <= 0) return { kind: "no_burn", remaining, burnPerDay: 0, meanPerDay: avg, resetsAt };
  const daysLeft = Math.max(0, remaining) / burn;
  const pauseMs = nowMs + daysLeft * 86_400_000;
  return {
    kind: pauseMs < Date.parse(resetsAt) ? "runs_out" : "resets_first",
    remaining,
    burnPerDay: burn,
    meanPerDay: avg,
    daysLeft,
    pauseAt: new Date(pauseMs).toISOString(),
    resetsAt,
  };
}
