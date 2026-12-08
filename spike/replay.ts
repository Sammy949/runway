// Spike step 4: replay dashboard endpoints (found in a HAR capture) with a PAT instead of a session cookie.
// Usage: bun spike/replay.ts   (NETLIFY_PAT from .env)
// Raw responses to spike/raw/replay/ (gitignored); a status table to stdout.

import { mkdirSync, writeFileSync } from "node:fs";

const TOKEN = process.env.NETLIFY_PAT;
if (!TOKEN) throw new Error("NETLIFY_PAT is not set");
const H = { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" };
mkdirSync("spike/raw/replay", { recursive: true });

const acct = ((await (await fetch("https://api.netlify.com/api/v1/accounts", { headers: H })).json()) as any[])[0];
const slug: string = acct.slug;
const id: string = acct.id;
const from = Date.parse(acct.current_billing_period_start);
const to = Date.parse(acct.next_billing_period_start) - 1;
const now = Date.now();

const sites = (await (await fetch(`https://api.netlify.com/api/v1/${slug}/sites?per_page=100`, { headers: H })).json()) as any[];
const site = sites.find((s) => s.name === "runway-for-netlify") ?? sites[0];

const V1 = "https://api.netlify.com/api/v1";
const ANALYTICS_HOSTS = ["https://api.netlify.com/analytics-api/v2", "https://analytics.services.netlify.com/v2"];
const range = `from=${from}&to=${to}`;
const obsBody = (name: string) =>
  JSON.stringify({ data: [{ attributes: { queries: [{ name, filters: [{ field: "Branch", op: "=", value: "__nf-no-branch-production-traffic" }] }] } }] });

type Req = { name: string; url: string; method?: string; body?: string };
const reqs: Req[] = [
  { name: "billing_credits", url: `${V1}/${slug}/billing/credits` },
  { name: "billing_credit_usage", url: `${V1}/${slug}/billing/credit_usage` },
  { name: "credit_usage_insights", url: `${V1}/${slug}/credit_usage_insights` },
  { name: "agent_runner_credit_usage", url: `${V1}/${slug}/agent_runner_credit_usage` },
  { name: "usage_costs", url: `${V1}/accounts/${id}/subscription/usage_costs` },
  { name: "subscription", url: `${V1}/accounts/${id}/subscription` },
  { name: "sites_summary", url: `${V1}/accounts/${id}/sites_summary` },
  { name: "bandwidth_ranking", url: `${V1}/accounts/${id}/bandwidth/ranking?limit=50&${range}` },
  { name: "bandwidth_timeseries", url: `${V1}/accounts/${id}/bandwidth/timeseries?${range}&resolution=day` },
  { name: "builds_per_site", url: `${V1}/${id}/builds/per_site?${range}&resolution=month` },
  { name: "site_usage", url: `${V1}/sites/${site.id}/usage` },
  { name: "obs_timeseries", method: "POST", url: `${V1}/sites/${site.id}/observability/query/timeseries?from_ts=${now - 3600e3}&to_ts=${now}&interval=60000`, body: obsBody("edge_requests_count") },
  { name: "obs_counts", method: "POST", url: `${V1}/sites/${site.id}/observability/query/counts?from_ts=${now - 3600e3}&to_ts=${now}`, body: obsBody("status_codes") },
];
for (const host of ANALYTICS_HOSTS) {
  const tag = host.includes("services") ? "svc" : "api";
  for (const m of ["web_requests", "functions", "builds", "ai_gateway_usage"])
    reqs.push({ name: `ui_${m}_${tag}`, url: `${host}/accounts/${id}/usage_insights/${m}?${range}&resolution=day&timezone=%2B0000` });
}

for (const r of reqs) {
  let status = 0, text = "";
  try {
    const res = await fetch(r.url, { method: r.method ?? "GET", headers: H, body: r.body });
    status = res.status;
    text = await res.text();
  } catch (e) {
    text = String(e);
  }
  let body: unknown = text;
  try { body = JSON.parse(text); } catch {}
  writeFileSync(`spike/raw/replay/${r.name}.json`, JSON.stringify({ status, body }, null, 2));
  console.log(String(status).padEnd(4), String(text.length).padStart(7), r.name);
}
