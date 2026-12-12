import type { Config } from "@netlify/functions";
import { netlifyClient } from "../../lib/netlify/api.ts";
import { loadReport } from "../../lib/report/load.ts";
import { alertEmailFor, sendTestAlert } from "../../lib/server/alerts.ts";
import { decryptToken, encryptToken } from "../../lib/server/crypto.ts";
import { db, type Sql } from "../../lib/server/db.ts";
import { err } from "../../lib/server/http.ts";
import { isEmail, mailerFromEnv, TEST_SENDER } from "../../lib/server/mail.ts";
import { sessionTeam } from "../../lib/server/session.ts";
import { teamSummary } from "../../lib/server/summaries.ts";

const TEST_INTERVAL_MS = 2 * 60_000;

// GET    -> { email, sender } for the connected team; ?suggest=1 -> { suggested } (the Netlify account's email)
// POST   { email } -> turn alerts on (or change the address) and send a confirmation
// POST   { test: true } -> send a test to the saved address
// DELETE -> turn alerts off
export default async (req: Request) => {
  const sql = db();
  const teamId = await sessionTeam(sql, req);
  if (!teamId) return err(401, "Not connected.");
  const mailer = mailerFromEnv();
  const sender = mailer.name === "log" ? "log" : mailer.from === TEST_SENDER ? "test" : "domain";

  if (req.method === "GET") {
    // The suggestion is a Netlify API call (~3s), so the form asks for it separately and never waits on it.
    if (new URL(req.url).searchParams.get("suggest") === "1") return Response.json({ suggested: await suggestedEmail(sql, teamId) }, { headers: { "Cache-Control": "private, no-store" } });
    return Response.json({ email: await alertEmailFor(sql, teamId), sender }, { headers: { "Cache-Control": "private, no-store" } });
  }
  if (req.method === "DELETE") {
    await sql`UPDATE teams SET alert_email_enc = NULL WHERE id = ${teamId}`;
    return Response.json({ ok: true, email: null });
  }

  const body = (await req.json().catch(() => ({}))) as { email?: unknown; test?: unknown };
  let email = await alertEmailFor(sql, teamId);
  if (body.test !== true) {
    const next = typeof body.email === "string" ? body.email.trim() : "";
    if (!isEmail(next)) return err(400, "That doesn't look like an email address.");
    await sql`UPDATE teams SET alert_email_enc = ${await encryptToken(next)} WHERE id = ${teamId}`;
    email = next;
  }
  if (!email) return err(400, "Turn alerts on first.");
  const saved = body.test === true ? "" : "Saved. ";

  // Confirmation / test email, rate limited so the form can't be used to flood an inbox.
  const [t] = await sql<{ alert_test_at: string | null }>`SELECT alert_test_at FROM teams WHERE id = ${teamId}`;
  if (t.alert_test_at && Date.now() - Date.parse(t.alert_test_at) < TEST_INTERVAL_MS) {
    return Response.json({ ok: true, email, sent: false, note: `${saved}A test went out a minute ago, so Runway didn't send another.` });
  }
  const report = await loadReport(sql, teamId);
  if (!report) return Response.json({ ok: true, email, sent: false, note: `${saved}Runway is still reading your usage, so no test yet.` });
  report.summary = await teamSummary(sql, teamId, report);
  await sql`UPDATE teams SET alert_test_at = now() WHERE id = ${teamId}`;
  try {
    await sendTestAlert(report, email, teamId, new URL(req.url).origin, mailer);
    return Response.json({ ok: true, email, sent: mailer.name !== "log", sender });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error(`[alerts] test for team ${teamId} failed:`, msg);
    // Resend's test sender only delivers to the Resend account's own address; retrying won't change that.
    if (sender === "test" && msg.startsWith("Resend 403")) {
      return Response.json({ ok: true, email, sent: false, note: `${saved}Email is in test mode on this deploy, so ${email} won't receive alerts. Only the site owner's address does.` });
    }
    return Response.json({ ok: true, email, sent: false, note: `${saved}The test email didn't send. Try again in a few minutes.` });
  }
};

async function suggestedEmail(sql: Sql, teamId: number): Promise<string | null> {
  try {
    const [t] = await sql<{ token_enc: string | null }>`SELECT token_enc FROM teams WHERE id = ${teamId}`;
    return t?.token_enc ? await netlifyClient(await decryptToken(t.token_enc)).userEmail() : null;
  } catch {
    return null;
  }
}

export const config: Config = { path: "/api/alerts", method: ["GET", "POST", "DELETE"] };
