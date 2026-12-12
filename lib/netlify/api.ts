// The only module that talks to Netlify. GET requests only, plus one read-only POST query (observability).
//
// UNDOCUMENTED endpoints are marked. They are what app.netlify.com itself calls, found by
// capturing the dashboard and verified to accept a Personal Access Token on 8 Dec 2026.
// They can change without notice: every parser here fails loudly rather than guessing.

const V1 = "https://api.netlify.com/api/v1";
const ANALYTICS = "https://analytics.services.netlify.com/v2"; // UNDOCUMENTED host
const RETRIES = 3;
const RETRY_STATUS = new Set([429, 500, 502, 503, 504]);

export class NetlifyApiError extends Error {
  status: number;
  endpoint: string;
  constructor(status: number, endpoint: string, detail: string) {
    super(`Netlify API ${status} on ${endpoint}: ${detail.slice(0, 200)}`);
    this.status = status;
    this.endpoint = endpoint;
  }
}

export type Client = ReturnType<typeof netlifyClient>;

export function netlifyClient(token: string, fetchImpl: typeof fetch = fetch) {
  async function call<T>(url: string, init?: { method?: "GET" | "POST"; body?: unknown }): Promise<T> {
    const endpoint = url.replace(/^https:\/\/[^/]+/, "").replace(/\?.*/, "");
    let res: Response | null = null;
    let text = "";
    for (let attempt = 0; ; attempt++) {
      try {
        res = await fetchImpl(url, {
          method: init?.method ?? "GET",
          headers: { Authorization: `Bearer ${token}`, ...(init?.body ? { "Content-Type": "application/json" } : {}) },
          body: init?.body ? JSON.stringify(init.body) : undefined,
        });
        text = await res.text();
        if (!RETRY_STATUS.has(res.status) || attempt >= RETRIES) break;
      } catch (e) {
        if (attempt >= RETRIES) throw new NetlifyApiError(0, endpoint, `network error: ${describe(e)}`);
      }
      await new Promise((r) => setTimeout(r, 400 * 3 ** attempt));
    }
    if (!res) throw new NetlifyApiError(0, endpoint, "no response");
    if (!res.ok) throw new NetlifyApiError(res.status, endpoint, text);
    try {
      return JSON.parse(text) as T;
    } catch {
      throw new NetlifyApiError(res.status, endpoint, "response was not JSON");
    }
  }

  return {
    /** Documented. Teams the token can see, with billing period fields (undocumented fields on a documented endpoint). */
    async accounts(): Promise<Account[]> {
      const raw = await call<any[]>(`${V1}/accounts`);
      return raw.map((a) => ({
        id: str(a.id),
        slug: str(a.slug),
        name: str(a.name),
        planSlug: a.type_slug ?? null,
        planCredits: a.plan_credits ?? null,
        periodStart: str(a.current_billing_period_start),
        periodEnd: str(a.next_billing_period_start),
        inOperationalMode: Boolean(a.in_operational_mode),
        daysUntilDisabled: a.days_until_disabled ?? null,
        // Undocumented. Users paste these when Netlify keeps a team paused after a reset or top-up.
        usagesExceeded: Array.isArray(a.usages_exceeded) ? a.usages_exceeded : [],
        sitesWithUsageExceeded: Array.isArray(a.sites_with_usage_exceeded) ? a.sites_with_usage_exceeded : [],
        limitsExceeded: Array.isArray(a.configurable_limits_exceeded) ? a.configurable_limits_exceeded : [],
        raw: a,
      }));
    },

    /** Documented. The token owner's email, used only to pre-fill the alert opt-in. */
    async userEmail(): Promise<string | null> {
      const u = await call<{ email?: unknown }>(`${V1}/user`);
      return typeof u.email === "string" && u.email.includes("@") ? u.email : null;
    },

    /** Documented. */
    async sites(slug: string): Promise<Site[]> {
      const out: Site[] = [];
      for (let page = 1; page <= 20; page++) {
        const batch = await call<any[]>(`${V1}/${enc(slug)}/sites?per_page=100&page=${page}`);
        for (const s of batch) out.push({ id: str(s.id), name: str(s.name), url: s.ssl_url ?? s.url ?? null, hosts: siteHosts(s) });
        if (batch.length < 100) break;
      }
      return out;
    },

    /** Documented. Production deploys created at or after sinceMs (newest first from the API; stops paging once older). */
    async productionDeploys(siteId: string, sinceMs: number): Promise<Deploy[]> {
      const out: Deploy[] = [];
      for (let page = 1; page <= 10; page++) {
        const batch = await call<any[]>(`${V1}/sites/${enc(siteId)}/deploys?production=true&per_page=100&page=${page}`);
        for (const d of batch)
          out.push({ id: str(d.id), state: str(d.state), context: str(d.context), skipped: d.skipped ?? null, created_at: str(d.created_at), published_at: d.published_at ?? null });
        const oldest = batch.at(-1);
        if (batch.length < 100 || (oldest && Date.parse(oldest.created_at) < sinceMs)) break;
      }
      return out.filter((d) => Date.parse(d.created_at) >= sinceMs);
    },

    /** UNDOCUMENTED. Live balance for the current period. */
    async credits(slug: string): Promise<Credits> {
      const r = await call<any>(`${V1}/${enc(slug)}/billing/credits`);
      const plan = r.plan_credits ?? {};
      const addons = r.credit_addons ?? {};
      return {
        used: num(plan.used) + num(addons.used ?? 0),
        available: num(plan.available) + num(addons.available ?? 0),
        total: num(plan.total) + num(addons.total ?? 0),
        blocks: (r.active_credit_blocks ?? []).map((b: any) => ({
          balance: num(b.balance),
          expiresAt: b.expiry_date ?? null,
          kind: b.grace_credit ? "grace" : b.coupon_credit ? "coupon" : b.subscription_allocation ? "plan" : "other",
        })),
        raw: r,
      };
    },

    /** UNDOCUMENTED. Current-period credits per Netlify metric id. */
    async creditUsage(slug: string): Promise<Record<string, { credits: number; usage: number }>> {
      const r = await call<Record<string, { credits_used: string; usage_used: string }>>(`${V1}/${enc(slug)}/billing/credit_usage`);
      return Object.fromEntries(Object.entries(r).map(([k, v]) => [k, { credits: num(v.credits_used), usage: num(v.usage_used) }]));
    },

    /** UNDOCUMENTED. ~90 days of daily credits per metric, up to yesterday. */
    async creditHistory(slug: string): Promise<DailyUsage[]> {
      const r = await call<any[]>(`${V1}/${enc(slug)}/credit_usage_insights`);
      return r.map((d) => ({
        date: str(d.date),
        metrics: Object.fromEntries((d.usage ?? []).map((u: any) => [str(u.metric_id), { credits: num(u.credit_cost), usage: num(u.metric_usage) }])),
      }));
    },

    /** UNDOCUMENTED. Bytes served per site hostname in [fromMs, toMs]. Works back ~90 days. Top 50 only. */
    async bandwidthBySite(accountId: string, fromMs: number, toMs: number): Promise<{ host: string; bytes: number }[]> {
      const r = await call<{ data: { path: string; count: number }[] }>(`${V1}/accounts/${enc(accountId)}/bandwidth/ranking?limit=50&from=${fromMs}&to=${toMs}`);
      return r.data.map((x) => ({ host: str(x.path), bytes: num(x.count) }));
    },

    /** UNDOCUMENTED. Production edge requests per hour for the last 24h (Netlify clamps the range to 24h). */
    async siteRequestsLast24h(siteId: string): Promise<{ hourStartMs: number; requests: number; byStatus: Record<string, number> }[]> {
      const now = Date.now();
      const body = { data: [{ attributes: { queries: [{ name: "edge_requests_count", filters: [{ field: "Branch", op: "=", value: "__nf-no-branch-production-traffic" }] }] } }] };
      const r = await call<any>(`${V1}/sites/${enc(siteId)}/observability/query/timeseries?from_ts=${now - 86_400_000}&to_ts=${now}&interval=3600000`, { method: "POST", body });
      const at = r?.data?.[0]?.attributes;
      if (!at || !Array.isArray(at.times)) throw new NetlifyApiError(200, "observability/query/timeseries", "unexpected shape");
      const series: { group_tags: string[] }[] = at.series ?? [];
      const values: number[][] = at.values ?? [];
      return (at.times as number[]).map((t, i) => {
        const byStatus: Record<string, number> = {};
        series.forEach((s, k) => {
          const code = (s.group_tags?.[0] ?? "StatusCode:unknown").replace("StatusCode:", "");
          byStatus[code] = (byStatus[code] ?? 0) + num(values[k]?.[i] ?? 0);
        });
        return { hourStartMs: t, requests: Object.values(byStatus).reduce((a, b) => a + b, 0), byStatus };
      });
    },

    /** UNDOCUMENTED host. Team-level daily web requests. */
    async teamRequestsDaily(accountId: string, fromMs: number, toMs: number): Promise<{ date: string; requests: number }[]> {
      const r = await call<{ data: { Time: string; Values: { count: number } }[] }>(
        `${ANALYTICS}/accounts/${enc(accountId)}/usage_insights/web_requests?from=${fromMs}&to=${toMs}&resolution=day&timezone=%2B0000`,
      );
      return r.data.map((d) => ({ date: str(d.Time).slice(0, 10), requests: num(d.Values?.count) }));
    },
  };
}

export type Account = {
  id: string; slug: string; name: string; planSlug: string | null; planCredits: number | null;
  periodStart: string; periodEnd: string; inOperationalMode: boolean; daysUntilDisabled: number | null;
  usagesExceeded: unknown[]; sitesWithUsageExceeded: unknown[]; limitsExceeded: unknown[]; raw: unknown;
};
export type Site = { id: string; name: string; url: string | null; hosts: string[] };
export type Deploy = { id: string; state: string; context: string; skipped: boolean | null; created_at: string; published_at: string | null };
export type Credits = { used: number; available: number; total: number; blocks: { balance: number; expiresAt: string | null; kind: string }[]; raw: unknown };
export type DailyUsage = { date: string; metrics: Record<string, { credits: number; usage: number }> };

function siteHosts(s: any): string[] {
  const hosts = new Set<string>();
  for (const u of [s.ssl_url, s.url]) if (u) try { hosts.add(new URL(u).host); } catch {}
  if (s.name) hosts.add(`${s.name}.netlify.app`);
  if (s.custom_domain) hosts.add(s.custom_domain);
  for (const d of s.domain_aliases ?? []) hosts.add(d);
  return [...hosts];
}

const enc = encodeURIComponent;
function str(v: unknown): string {
  if (typeof v !== "string") throw new NetlifyApiError(200, "parse", `expected string, got ${typeof v}`);
  return v;
}
function num(v: unknown): number {
  const n = typeof v === "string" ? Number(v) : v;
  if (typeof n !== "number" || !Number.isFinite(n)) throw new NetlifyApiError(200, "parse", `expected number, got ${JSON.stringify(v)}`);
  return n;
}


/** Node's fetch hides the real reason ("fetch failed") in error.cause. */
function describe(e: unknown): string {
  if (!(e instanceof Error)) return String(e);
  const c = (e as Error & { cause?: { code?: string; message?: string } }).cause;
  return c ? `${e.message} (${c.code ?? ""} ${c.message ?? ""})`.trim() : e.message;
}
