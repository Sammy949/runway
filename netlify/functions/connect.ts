import type { Config } from "@netlify/functions";
import { netlifyClient, NetlifyApiError } from "../../lib/netlify/api.ts";
import { encryptToken } from "../../lib/server/crypto.ts";
import { db } from "../../lib/server/db.ts";
import { err, queueSnapshot } from "../../lib/server/http.ts";
import { createSession } from "../../lib/server/session.ts";

// POST { token, accountId? } -> validates the token, stores it encrypted, starts a session and the first snapshot.
export default async (req: Request) => {
  let body: { token?: unknown; accountId?: unknown };
  try {
    body = await req.json();
  } catch {
    return err(400, "Send JSON: { token }");
  }
  const token = typeof body.token === "string" ? body.token.trim() : "";
  if (token.length < 20 || token.length > 200 || /\s/.test(token)) return err(400, "That doesn't look like a Netlify personal access token.");

  const nf = netlifyClient(token);
  let accounts;
  try {
    accounts = await nf.accounts();
  } catch (e) {
    if (e instanceof NetlifyApiError && e.status === 401) return err(401, "Netlify rejected that token. Check it hasn't expired.");
    console.error(`connect: accounts failed: ${e instanceof Error ? `${e.name}: ${e.message}` : String(e)}`);
    return err(502, "Couldn't reach Netlify. Try again in a minute.");
  }
  if (accounts.length === 0) return err(400, "That token can't see any teams.");
  const acct = typeof body.accountId === "string" ? accounts.find((a) => a.id === body.accountId) : accounts.length === 1 ? accounts[0] : null;
  if (!acct) return Response.json({ chooseTeam: accounts.map((a) => ({ id: a.id, name: a.name, plan: a.planSlug })) }, { status: 300 });

  // Credit endpoints are what Runway needs; fail now rather than after storing the token.
  try {
    await nf.credits(acct.slug);
  } catch {
    return err(400, "Runway couldn't read credit usage for that team. It needs a team on a credit-based plan.");
  }

  const sql = db();
  const tokenEnc = await encryptToken(token);
  const [row] = await sql<{ id: string }>`
    INSERT INTO teams (netlify_account_id, slug, name, plan, token_enc)
    VALUES (${acct.id}, ${acct.slug}, ${acct.name}, ${acct.planSlug}, ${tokenEnc})
    ON CONFLICT (netlify_account_id) DO UPDATE SET slug = EXCLUDED.slug, name = EXCLUDED.name, plan = EXCLUDED.plan, token_enc = EXCLUDED.token_enc
    RETURNING id`;
  const teamId = Number(row.id);
  const cookie = await createSession(sql, teamId);
  await queueSnapshot(sql, teamId, new URL(req.url).origin);
  return Response.json({ ok: true, team: { name: acct.name } }, { headers: { "Set-Cookie": cookie } });
};

export const config: Config = { path: "/api/connect", method: "POST" };
