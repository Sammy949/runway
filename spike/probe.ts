// Spike probe (handoff section 5). GET requests only.
// Usage: NETLIFY_PAT=... bun spike/probe.ts   (or put NETLIFY_PAT in .env; Bun loads it)
// Writes raw responses to spike/raw/ (gitignored) and redacted copies to spike/fixtures/.

import { mkdirSync, writeFileSync } from "node:fs";

const TOKEN = process.env.NETLIFY_PAT;
if (!TOKEN) {
  console.error("NETLIFY_PAT is not set. Add it to .env or the shell.");
  process.exit(1);
}
const API = "https://api.netlify.com/api/v1";
mkdirSync("spike/raw", { recursive: true });
mkdirSync("spike/fixtures", { recursive: true });

type Hit = { name: string; path: string; status: number; ms: number; bytes: number; note?: string };
const log: Hit[] = [];

async function get(name: string, path: string): Promise<unknown> {
  const t0 = performance.now();
  const res = await fetch(API + path, { headers: { Authorization: `Bearer ${TOKEN}` } });
  const text = await res.text();
  const ms = Math.round(performance.now() - t0);
  let body: unknown = text;
  try { body = JSON.parse(text); } catch { /* keep text */ }
  log.push({ name, path: redactPath(path), status: res.status, ms, bytes: text.length });
  const file = name.replace(/[^a-z0-9_-]/gi, "_");
  writeFileSync(`spike/raw/${file}.json`, JSON.stringify({ path, status: res.status, body }, null, 2));
  writeFileSync(`spike/fixtures/${file}.json`, JSON.stringify({ path: redactPath(path), status: res.status, body: redact(body) }, null, 2));
  console.log(`${res.status} ${ms}ms ${name}`);
  return res.ok ? body : null;
}

// Stable placeholders so relations between fixtures survive redaction.
const seen = new Map<string, string>();
function alias(kind: string, v: string) {
  const k = `${kind}:${v}`;
  if (!seen.has(k)) seen.set(k, `${kind}_${seen.size + 1}`);
  return seen.get(k)!;
}
const SENSITIVE = /(^id$|_id$|^slug$|name$|email|url$|domain|^commit_ref$|^title$|^branch$|^repo|avatar|^owner|^ssl|^deploy_key|^password|token|^committer|^links?$|^screenshot)/i;
function redact(v: unknown, key = ""): unknown {
  if (Array.isArray(v)) return v.map((x) => redact(x, key));
  if (v && typeof v === "object")
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, redact(x, k)]));
  if (typeof v === "string" && SENSITIVE.test(key)) return alias(key.toLowerCase(), v);
  if (typeof v === "string" && /@/.test(v)) return alias("email", v);
  return v;
}
function redactPath(p: string) {
  let out = p;
  for (const [k, a] of seen) out = out.split(k.slice(k.indexOf(":") + 1)).join(a);
  return out;
}

// 1. Teams
const accounts = (await get("accounts", "/accounts")) as any[] | null;
if (!accounts?.length) {
  console.error("No accounts returned. Check the token.");
  process.exit(1);
}
for (const a of accounts) {
  redact(a); // registers aliases for this account's ids/slugs
  const slug = a.slug as string;
  const tag = alias("slug", slug);

  // 2. Undocumented legacy bandwidth endpoint
  await get(`${tag}_bandwidth`, `/accounts/${slug}/bandwidth`);

  // Cheap guesses at credit endpoints. 404s are expected and still informative.
  for (const g of ["usage", "credits", "credit_usage", "billing", "subscriptions", "metrics", "usage_insights"]) {
    await get(`${tag}_guess_${g}`, `/accounts/${slug}/${g}`);
  }

  // 3. Sites and 5. production deploys
  const sites = ((await get(`${tag}_sites`, `/${slug}/sites?per_page=100`)) as any[] | null) ?? [];
  const periodStart: string | null = a.current_billing_period_start ?? null; // verified field name, spike 8 Dec
  const summary: any[] = [];
  for (const s of sites) {
    redact(s);
    const stag = alias("id", s.id);
    const deploys: any[] = [];
    for (let page = 1; page <= 3; page++) {
      const batch = (await get(`${tag}_${stag}_deploys_p${page}`, `/sites/${s.id}/deploys?production=true&per_page=100&page=${page}`)) as any[] | null;
      if (!batch?.length) break;
      deploys.push(...batch);
      if (batch.length < 100) break;
    }
    const states: Record<string, number> = {};
    for (const d of deploys) states[`${d.state}|skipped=${!!d.skipped}|ctx=${d.context}`] = (states[`${d.state}|skipped=${!!d.skipped}|ctx=${d.context}`] ?? 0) + 1;
    const counted = deploys.filter((d) => d.state === "ready" && !d.skipped && d.context === "production");
    const inPeriod = periodStart ? counted.filter((d) => Date.parse(d.created_at) >= Date.parse(periodStart)) : counted;
    summary.push({ site: stag, deploys_fetched: deploys.length, states, counted_ready_prod: counted.length, counted_in_period: inPeriod.length, credits_in_period: inPeriod.length * 15 });
  }
  writeFileSync(`spike/fixtures/${tag}_deploy_summary.json`, JSON.stringify({ period_start_field: periodStart, account_keys: Object.keys(a), summary }, null, 2));
}

writeFileSync("spike/fixtures/_log.json", JSON.stringify(log, null, 2));
console.log("\nDone. Check spike/fixtures/ before committing anything: redaction is best-effort.");
