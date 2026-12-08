// Netlify credit unit costs (handoff s4, from Netlify billing docs) and exact per-project meters.

export const CREDITS = {
  productionDeploy: 15,
  perGiB: 20, // bandwidth. Billing "GB" is GiB: verified 8 Dec against per-site bytes (ratio 2^30/1e9).
  per10kRequests: 2,
  perGBHour: 10, // compute
  perAiDollar: 180,
} as const;

export const GIB = 2 ** 30;

export const bandwidthCredits = (bytes: number) => (bytes / GIB) * CREDITS.perGiB;
export const requestCredits = (requests: number) => (requests / 10_000) * CREDITS.per10kRequests;

export type DeployLike = {
  state: string;
  context: string;
  skipped?: boolean | null;
  created_at: string;
};

/** A deploy costs credits only if it is a successful, non-skipped production deploy. Previews, branch deploys and failures are free. */
export function isBillableDeploy(d: DeployLike): boolean {
  return d.context === "production" && d.state === "ready" && !d.skipped;
}

/** Billable production deploys created in [fromMs, toMs). */
export function billableDeploys<T extends DeployLike>(deploys: T[], fromMs: number, toMs: number): T[] {
  return deploys.filter((d) => {
    const t = Date.parse(d.created_at);
    return isBillableDeploy(d) && t >= fromMs && t < toMs;
  });
}

export const deployCredits = (count: number) => count * CREDITS.productionDeploy;

/** Netlify metric ids (billing/credit_usage, credit_usage_insights) grouped into the five meters Runway shows. */
export const METER_OF: Record<string, Meter> = {
  production_deploys: "deploys",
  bandwidth: "bandwidth",
  db_bandwidth: "bandwidth",
  web_requests: "requests",
  functions_compute: "compute",
  db_compute: "compute",
  agent_runner_compute: "compute",
  dev_server_compute: "compute",
  ai_gateway_ai_inference: "ai",
  agent_runner_ai_inference: "ai",
};
export type Meter = "deploys" | "bandwidth" | "requests" | "compute" | "ai" | "other";

export function byMeter(metrics: Record<string, { credits: number }>): Record<Meter, number> {
  const out: Record<Meter, number> = { deploys: 0, bandwidth: 0, requests: 0, compute: 0, ai: 0, other: 0 };
  for (const [id, m] of Object.entries(metrics)) out[METER_OF[id] ?? "other"] += m.credits;
  return out;
}
