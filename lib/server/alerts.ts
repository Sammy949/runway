// Sends a team's email alerts after a snapshot. Opt-in only, one email a day at most, each alert once.

import { alertEmail, alertsFor, unsent, type Alert } from "../domain/alerts.ts";
import type { Report } from "../report/build.ts";
import { decryptToken, unsubscribeSignature } from "./crypto.ts";
import type { Sql } from "./db.ts";
import { mailerFromEnv, type Mailer } from "./mail.ts";

export const UNSUBSCRIBE_PATH = "/api/alerts/unsubscribe";

export async function alertLinks(origin: string, teamId: number) {
  return { report: `${origin}/report`, unsubscribe: `${origin}${UNSUBSCRIBE_PATH}?t=${teamId}&s=${await unsubscribeSignature(teamId)}` };
}

/** One-click unsubscribe headers (RFC 8058), which mail clients show as an "Unsubscribe" button. */
const listHeaders = (unsubscribe: string) => ({ "List-Unsubscribe": `<${unsubscribe}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" });

export async function alertEmailFor(sql: Sql, teamId: number): Promise<string | null> {
  const [t] = await sql<{ alert_email_enc: string | null }>`SELECT alert_email_enc FROM teams WHERE id = ${teamId}`;
  return t?.alert_email_enc ? decryptToken(t.alert_email_enc) : null;
}

export type AlertRun = { sent: string[]; skipped?: "off" | "none_new" | "sent_today" | "claimed_elsewhere" };

/** Called after a successful snapshot. Never throws: a failed email must not fail the snapshot. */
export async function sendTeamAlerts(sql: Sql, teamId: number, report: Report, origin: string, mailer: Mailer = mailerFromEnv(), now = Date.now()): Promise<AlertRun> {
  try {
    const to = await alertEmailFor(sql, teamId);
    if (!to) return { sent: [], skipped: "off" };
    const sentRows = await sql<{ key: string; sent_at: string }>`SELECT key, sent_at FROM alerts_sent WHERE team_id = ${teamId}`;
    const fresh = unsent(alertsFor(report), new Set(sentRows.map((r) => r.key)));
    if (fresh.length === 0) return { sent: [], skipped: "none_new" };
    const todayStart = Date.parse(new Date(now).toISOString().slice(0, 10) + "T00:00:00Z");
    if (sentRows.some((r) => Date.parse(r.sent_at) >= todayStart)) return { sent: [], skipped: "sent_today" };

    // Claim the keys before sending, so two snapshots running at once can't both email.
    const claimed: Alert[] = [];
    for (const a of fresh) {
      const rows = await sql`INSERT INTO alerts_sent (team_id, key) VALUES (${teamId}, ${a.key}) ON CONFLICT DO NOTHING RETURNING key`;
      if (rows.length) claimed.push(a);
    }
    if (claimed.length === 0) return { sent: [], skipped: "claimed_elsewhere" };
    try {
      const links = await alertLinks(origin, teamId);
      const email = alertEmail(report, claimed, links);
      const { id } = await mailer.send({ to, ...email, headers: listHeaders(links.unsubscribe), idempotencyKey: `runway-${teamId}-${claimed.map((a) => a.key).join("|")}` });
      for (const a of claimed) {
        await sql`UPDATE alerts_sent SET message_id = ${id} WHERE team_id = ${teamId} AND key = ${a.key}`;
        for (const k of a.alsoMarks) await sql`INSERT INTO alerts_sent (team_id, key, message_id) VALUES (${teamId}, ${k}, ${id}) ON CONFLICT DO NOTHING`;
      }
      return { sent: claimed.map((a) => a.key) };
    } catch (e) {
      // Release the claim so the next snapshot tries again.
      for (const a of claimed) await sql`DELETE FROM alerts_sent WHERE team_id = ${teamId} AND key = ${a.key}`;
      throw e;
    }
  } catch (e) {
    console.error(`[alerts] team ${teamId} failed:`, e instanceof Error ? e.message : e);
    return { sent: [] };
  }
}

/** The opt-in confirmation, also used by "Send a test". Throws on a provider error so the caller can show it. */
export async function sendTestAlert(report: Report, to: string, teamId: number, origin: string, mailer: Mailer = mailerFromEnv()) {
  const links = await alertLinks(origin, teamId);
  return mailer.send({ to, ...alertEmail(report, [], links, true), headers: listHeaders(links.unsubscribe) });
}
