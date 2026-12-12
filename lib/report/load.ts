// Load a connected team's stored data and build its report.
import type { Anomaly } from "../domain/anomalies.ts";
import type { Sql } from "../server/db.ts";
import { buildReport, type Report } from "./build.ts";

const DAY = 86_400_000;

export async function loadReport(sql: Sql, teamId: number, now = Date.now()): Promise<Report | null> {
  const [t] = await sql<any>`
    SELECT name, slug, plan, balance_used, balance_available, balance_total, in_operational_mode, last_snapshot_at,
      billing_period_start, billing_period_end, usages_exceeded, sites_with_usage_exceeded, limits_exceeded, flags_seen_at
    FROM teams WHERE id = ${teamId}`;
  if (!t || t.balance_total === null) return null;
  const since = new Date(now - 45 * DAY).toISOString().slice(0, 10);
  const [daily, projects, pdaily, anomalies, requests] = await Promise.all([
    sql<any>`SELECT to_char(day, 'YYYY-MM-DD') AS date, credits_used_total, by_meter, source FROM team_daily WHERE team_id = ${teamId} AND day >= ${since}::date`,
    sql<any>`SELECT id, name, url, netlify_site_id FROM projects WHERE team_id = ${teamId}`,
    sql<any>`SELECT pd.project_id, to_char(pd.day, 'YYYY-MM-DD') AS date, pd.prod_deploys, pd.bandwidth_bytes
             FROM project_daily pd JOIN projects p ON p.id = pd.project_id WHERE p.team_id = ${teamId} AND pd.day >= ${since}::date`,
    sql<any>`SELECT project_id, to_char(day, 'YYYY-MM-DD') AS day, kind, severity, evidence FROM anomalies
             WHERE team_id = ${teamId} AND day >= ${new Date(now - 2 * DAY).toISOString().slice(0, 10)}::date`,
    // Every day kept, not only the last 14: the report says how much history Runway holds.
    sql<any>`SELECT ph.project_id, to_char(ph.hour AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS date, sum(ph.requests) AS requests
             FROM project_hourly ph JOIN projects p ON p.id = ph.project_id WHERE p.team_id = ${teamId} GROUP BY 1, 2`,
  ]);
  return buildReport({
    team: { name: t.name, plan: t.plan, sample: false, slug: t.slug },
    now,
    balance: { used: Number(t.balance_used), available: Number(t.balance_available), total: Number(t.balance_total) },
    // Exact reset instants (midnight Pacific), stored as timestamptz.
    period: { start: new Date(t.billing_period_start).toISOString(), end: new Date(t.billing_period_end).toISOString() },
    operationalMode: Boolean(t.in_operational_mode),
    teamDaily: daily.map((d: any) => ({ date: d.date, total: Number(d.credits_used_total), byMeter: d.by_meter ?? {}, live: d.source === "live" })),
    projects: projects.map((p: any) => ({ id: String(p.id), name: p.name, url: p.url, netlifyId: p.netlify_site_id })),
    projectDaily: pdaily.map((d: any) => ({ projectId: String(d.project_id), date: d.date, deploys: Number(d.prod_deploys), bandwidthBytes: Number(d.bandwidth_bytes ?? 0) })),
    anomalies: anomalies.map((a: any): Anomaly => ({ kind: a.kind, projectId: a.project_id ? String(a.project_id) : undefined, day: a.day, severity: a.severity, evidence: a.evidence })),
    requestDaily: requests.map((r: any) => ({ projectId: String(r.project_id), date: r.date, requests: Number(r.requests) })),
    lastSnapshotAt: t.last_snapshot_at ? new Date(t.last_snapshot_at).toISOString() : null,
    limitFlags: {
      usagesExceeded: t.usages_exceeded ?? [], sitesWithUsageExceeded: t.sites_with_usage_exceeded ?? [], limitsExceeded: t.limits_exceeded ?? [],
      seenAt: t.flags_seen_at ? new Date(t.flags_seen_at).toISOString() : null,
    },
  });
}
