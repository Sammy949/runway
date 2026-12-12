// Daily snapshot for one team: pull from Netlify, store in Netlify Database, run anomaly rules.
// Idempotent: every write is an upsert, so re-running a day overwrites it.

import { netlifyClient, type Client } from "../netlify/api.ts";
import { bandwidthCredits, byMeter, deployCredits, isBillableDeploy } from "../domain/credits.ts";
import { aiJump, bandwidthSpike, burnJump, deployLoop, requestSpike, RULES, type Anomaly } from "../domain/anomalies.ts";
import { decryptToken } from "./crypto.ts";
import { json, pool, type Sql } from "./db.ts";
import { loadReport } from "../report/load.ts";
import { refreshTeamSummary, teamSummary } from "./summaries.ts";
import { sendTeamAlerts } from "./alerts.ts";

const DAY = 86_400_000;
const BACKFILL_DAYS = 90;
const REFRESH_DAYS = 2; // always re-pull the most recent days: Netlify's numbers settle late
const CONCURRENCY = 6;

const utcDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const dayStart = (d: string) => Date.parse(`${d}T00:00:00Z`);

export type SnapshotResult = { alerts: string[]; days: number; projects: number; anomalies: number; requestErrors: number; ms: number };

export async function runSnapshot(sql: Sql, teamId: number, client?: Client): Promise<SnapshotResult> {
  const t0 = Date.now();
  const [team] = await sql<{ netlify_account_id: string; token_enc: string | null; created_at: string; project_data_through: string | null }>`
    SELECT netlify_account_id, token_enc, created_at, to_char(project_data_through, 'YYYY-MM-DD') AS project_data_through FROM teams WHERE id = ${teamId}`;
  if (!team) throw new Error(`team ${teamId} not found`);
  if (!team.token_enc) throw new Error("team has no stored token");
  await sql`UPDATE teams SET snapshot_status = 'running', snapshot_started_at = now(), snapshot_error = NULL WHERE id = ${teamId}`;

  try {
    const nf = client ?? netlifyClient(await decryptToken(team.token_enc));
    const acct = (await nf.accounts()).find((a) => a.id === team.netlify_account_id);
    if (!acct) throw new Error("This token can no longer see the team. Reconnect with a new token.");

    const [credits, history, sites] = await Promise.all([nf.credits(acct.slug), nf.creditHistory(acct.slug), nf.sites(acct.slug)]);
    const now = Date.now();
    const today = utcDay(now);

    await sql`
      UPDATE teams SET slug = ${acct.slug}, name = ${acct.name}, plan = ${acct.planSlug}, monthly_allotment = ${Math.round(credits.total)},
        billing_period_start = ${acct.periodStart}::timestamptz, billing_period_end = ${acct.periodEnd}::timestamptz,
        balance_used = ${credits.used}, balance_available = ${credits.available}, balance_total = ${credits.total},
        in_operational_mode = ${acct.inOperationalMode},
        usages_exceeded = ${JSON.stringify(acct.usagesExceeded)}::jsonb,
        sites_with_usage_exceeded = ${JSON.stringify(acct.sitesWithUsageExceeded)}::jsonb,
        limits_exceeded = ${JSON.stringify(acct.limitsExceeded)}::jsonb,
        flags_seen_at = CASE
          WHEN ${acct.usagesExceeded.length + acct.sitesWithUsageExceeded.length + acct.limitsExceeded.length} = 0 THEN NULL
          ELSE COALESCE(flags_seen_at, now()) END
      WHERE id = ${teamId}`;

    // Projects
    const projectIds = new Map<string, number>(); // netlify site id -> our id
    for (const s of sites) {
      const [row] = await sql<{ id: string }>`
        INSERT INTO projects (team_id, netlify_site_id, name, url, hosts)
        VALUES (${teamId}, ${s.id}, ${s.name}, ${s.url}, string_to_array(${s.hosts.join(",")}, ','))
        ON CONFLICT (team_id, netlify_site_id) DO UPDATE SET name = EXCLUDED.name, url = EXCLUDED.url, hosts = EXCLUDED.hosts
        RETURNING id`;
      projectIds.set(s.id, Number(row.id));
    }

    // Team daily history (completed days from Netlify) plus today's live partial.
    const periodStartMs = Date.parse(acct.periodStart);
    for (const d of history) {
      const total = Object.values(d.metrics).reduce((s, m) => s + m.credits, 0);
      await sql`
        INSERT INTO team_daily (team_id, day, credits_used_total, by_meter, source, raw)
        VALUES (${teamId}, ${d.date}, ${total}, ${json(byMeter(d.metrics))}::jsonb, 'api', ${json(d.metrics)}::jsonb)
        ON CONFLICT (team_id, day) DO UPDATE SET credits_used_total = EXCLUDED.credits_used_total, by_meter = EXCLUDED.by_meter,
          source = 'api', raw = EXCLUDED.raw, fetched_at = now()`;
    }
    const histInPeriod = history.filter((d) => dayStart(d.date) + DAY > periodStartMs).reduce((s, d) => s + Object.values(d.metrics).reduce((a, m) => a + m.credits, 0), 0);
    if (!history.some((d) => d.date === today)) {
      await sql`
        INSERT INTO team_daily (team_id, day, credits_used_total, balance_remaining, source, raw)
        VALUES (${teamId}, ${today}, ${Math.max(0, credits.used - histInPeriod)}, ${credits.available}, 'live', ${json(credits.raw)}::jsonb)
        ON CONFLICT (team_id, day) DO UPDATE SET credits_used_total = EXCLUDED.credits_used_total, balance_remaining = EXCLUDED.balance_remaining,
          raw = EXCLUDED.raw, fetched_at = now()
        WHERE team_daily.source = 'live'`;
    }

    // Completed UTC days that need per-project data: everything after the high-water mark (minus a refresh margin), capped at 90 days.
    const yesterday = utcDay(now - DAY);
    const toFetch: string[] = [];
    for (let i = BACKFILL_DAYS; i >= 1; i--) {
      const d = utcDay(now - i * DAY);
      if (!team.project_data_through || d > team.project_data_through || i <= REFRESH_DAYS) toFetch.push(d);
    }
    toFetch.push(today); // partial day, re-fetched every run; project_data_through stays at yesterday

    // Bandwidth per site per day (ranking is keyed by hostname).
    const hostToSite = new Map<string, string>();
    for (const s of sites) for (const h of s.hosts) hostToSite.set(h, s.id);
    const bwByDay = new Map<string, Map<string, number>>();
    await pool(toFetch, CONCURRENCY, async (d) => {
      const rows = await nf.bandwidthBySite(acct.id, dayStart(d), Math.min(dayStart(d) + DAY - 1, now));
      const m = new Map<string, number>();
      for (const r of rows) {
        const site = hostToSite.get(r.host);
        if (site) m.set(site, (m.get(site) ?? 0) + r.bytes);
      }
      bwByDay.set(d, m);
    });

    // Production deploys per site, back to the oldest day we fetch.
    const sinceMs = toFetch.length ? dayStart(toFetch[0]) : now - REFRESH_DAYS * DAY;
    const deploysBySite = new Map<string, Awaited<ReturnType<Client["productionDeploys"]>>>();
    await pool(sites, CONCURRENCY, async (s) => deploysBySite.set(s.id, await nf.productionDeploys(s.id, sinceMs)));

    for (const s of sites) {
      const pid = projectIds.get(s.id)!;
      const deploys = (deploysBySite.get(s.id) ?? []).filter(isBillableDeploy);
      for (const d of toFetch) {
        const bytes = bwByDay.get(d)?.get(s.id) ?? 0;
        const n = deploys.filter((x) => x.created_at.slice(0, 10) === d).length;
        if (bytes === 0 && n === 0) continue;
        const attributed = deployCredits(n) + bandwidthCredits(bytes);
        await sql`
          INSERT INTO project_daily (project_id, day, prod_deploys, deploy_credits, bandwidth_bytes, attributed_credits, attribution_quality)
          VALUES (${pid}, ${d}, ${n}, ${deployCredits(n)}, ${bytes}, ${attributed}, 'exact')
          ON CONFLICT (project_id, day) DO UPDATE SET prod_deploys = EXCLUDED.prod_deploys, deploy_credits = EXCLUDED.deploy_credits,
            bandwidth_bytes = EXCLUDED.bandwidth_bytes, attributed_credits = EXCLUDED.attributed_credits`;
      }
    }

    // Requests per site per hour: Netlify keeps only 24h, so we keep the history.
    let requestErrors = 0;
    await pool(sites, CONCURRENCY, async (s) => {
      try {
        const hours = await nf.siteRequestsLast24h(s.id);
        const pid = projectIds.get(s.id)!;
        for (const h of hours) {
          if (h.requests === 0) continue;
          await sql`
            INSERT INTO project_hourly (project_id, hour, requests, by_status)
            VALUES (${pid}, ${new Date(h.hourStartMs).toISOString()}, ${h.requests}, ${json(h.byStatus)}::jsonb)
            ON CONFLICT (project_id, hour) DO UPDATE SET requests = EXCLUDED.requests, by_status = EXCLUDED.by_status`;
        }
      } catch (e) {
        requestErrors++; // per-site failure is not fatal for the snapshot
        if (requestErrors === 1) console.warn(`snapshot: requests for a site failed: ${e instanceof Error ? e.message : e}`);
      }
    });

    // Anomalies.
    const found: Anomaly[] = [];
    const teamSeries = history.map((d) => ({ date: d.date, total: Object.values(d.metrics).reduce((s, m) => s + m.credits, 0), ai: byMeter(d.metrics).ai }));
    const last = teamSeries.at(-1);
    if (last) {
      const prev = teamSeries.slice(-1 - RULES.trailingDays, -1);
      const b = burnJump(last.date, last.total, prev.map((x) => x.total));
      const a = aiJump(last.date, last.ai, prev.map((x) => x.ai));
      if (b) found.push(b);
      if (a) found.push(a);
    }
    const trailingDays = Array.from({ length: RULES.trailingDays }, (_, i) => utcDay(now - (RULES.trailingDays + 1 - i) * DAY));
    const series = await sql<{ project_id: string; day: string; bandwidth_bytes: string | null; prod_deploys: number }>`
      SELECT pd.project_id, to_char(pd.day, 'YYYY-MM-DD') AS day, pd.bandwidth_bytes, pd.prod_deploys
      FROM project_daily pd JOIN projects p ON p.id = pd.project_id
      WHERE p.team_id = ${teamId} AND pd.day >= ${trailingDays[0]}::date AND pd.day <= ${yesterday}::date`;
    const hourly = await sql<{ project_id: string; day: string; requests: string }>`
      SELECT ph.project_id, to_char(ph.hour AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, sum(ph.requests) AS requests
      FROM project_hourly ph JOIN projects p ON p.id = ph.project_id
      WHERE p.team_id = ${teamId} AND ph.hour >= ${trailingDays[0]}::date AND ph.hour < ${today}::date
      GROUP BY 1, 2`;
    const collectingSince = utcDay(Date.parse(team.created_at) + DAY); // first full UTC day of request collection
    for (const s of sites) {
      const pid = projectIds.get(s.id)!;
      const rows = series.filter((r) => Number(r.project_id) === pid);
      const bytesOn = (d: string) => Number(rows.find((r) => r.day === d)?.bandwidth_bytes ?? 0);
      const deploysOn = (d: string) => rows.find((r) => r.day === d)?.prod_deploys ?? 0;
      const t = bandwidthSpike(String(pid), yesterday, bytesOn(yesterday), trailingDays.map(bytesOn));
      const l = deployLoop(String(pid), yesterday, (deploysBySite.get(s.id) ?? []), trailingDays.map(deploysOn));
      if (t) found.push(t);
      if (l) found.push(l);
      const reqDays = trailingDays.filter((d) => d >= collectingSince);
      if (yesterday >= collectingSince && reqDays.length >= 3) {
        const reqOn = (d: string) => Number(hourly.find((h) => Number(h.project_id) === pid && h.day === d)?.requests ?? 0);
        const r = requestSpike(String(pid), yesterday, reqOn(yesterday), reqDays.map(reqOn));
        if (r) found.push(r);
      }
    }
    for (const a of found) {
      await sql`
        INSERT INTO anomalies (team_id, project_id, day, kind, severity, evidence)
        VALUES (${teamId}, ${a.projectId ? Number(a.projectId) : null}, ${a.day}, ${a.kind}, ${a.severity}, ${json(a.evidence)}::jsonb)
        ON CONFLICT (team_id, COALESCE(project_id, 0), day, kind) DO UPDATE SET severity = EXCLUDED.severity, evidence = EXCLUDED.evidence`;
    }

    await sql`UPDATE teams SET snapshot_status = 'ok', last_snapshot_at = now(), project_data_through = ${yesterday}::date WHERE id = ${teamId}`;
    const report = await loadReport(sql, teamId);
    let alerts: string[] = [];
    if (report) {
      await refreshTeamSummary(sql, teamId, report);
      report.summary = await teamSummary(sql, teamId, report);
      alerts = (await sendTeamAlerts(sql, teamId, report, process.env.URL ?? "http://localhost:8888")).sent;
    }
    return { alerts, days: toFetch.length - 1, projects: sites.length, anomalies: found.length, requestErrors, ms: Date.now() - t0 };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await sql`UPDATE teams SET snapshot_status = 'error', snapshot_error = ${msg.slice(0, 500)} WHERE id = ${teamId}`;
    throw err;
  }
}
