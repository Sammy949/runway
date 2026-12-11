// Shared by both ways of connecting (pasted token, Netlify sign-in): validate the token, pick the team,
// check credits are readable, store the token encrypted, start a session and the first snapshot.

import { netlifyClient, NetlifyApiError } from "../netlify/api.ts";
import { encryptToken } from "./crypto.ts";
import type { Sql } from "./db.ts";
import { queueSnapshot } from "./http.ts";
import { createSession } from "./session.ts";

export type TeamChoice = { id: string; name: string; plan: string | null };
export type ConnectResult =
  | { kind: "ok"; teamName: string; cookie: string }
  | { kind: "choose"; teams: TeamChoice[] }
  | { kind: "error"; status: number; code: "rejected" | "unreachable" | "no_teams" | "no_credits"; message: string };

const MESSAGES = {
  rejected: "Netlify rejected that token. Check it hasn't expired.",
  unreachable: "Couldn't reach Netlify. Try again in a minute.",
  no_teams: "That account can't see any teams.",
  no_credits: "Runway couldn't read credit usage for that team. It needs a team on a credit-based plan.",
} as const;
const fail = (status: number, code: keyof typeof MESSAGES): ConnectResult => ({ kind: "error", status, code, message: MESSAGES[code] });

/** Teams the token can see, or an error result. */
export async function teamsFor(token: string): Promise<TeamChoice[] | ConnectResult> {
  try {
    const accounts = await netlifyClient(token).accounts();
    if (accounts.length === 0) return fail(400, "no_teams");
    return accounts.map((a) => ({ id: a.id, name: a.name, plan: a.planSlug }));
  } catch (e) {
    if (e instanceof NetlifyApiError && e.status === 401) return fail(401, "rejected");
    console.error(`connect: accounts failed: ${e instanceof Error ? `${e.name}: ${e.message}` : String(e)}`);
    return fail(502, "unreachable");
  }
}

export async function connectWithToken(sql: Sql, token: string, accountId: string | null, origin: string): Promise<ConnectResult> {
  const nf = netlifyClient(token);
  let accounts;
  try {
    accounts = await nf.accounts();
  } catch (e) {
    if (e instanceof NetlifyApiError && e.status === 401) return fail(401, "rejected");
    console.error(`connect: accounts failed: ${e instanceof Error ? `${e.name}: ${e.message}` : String(e)}`);
    return fail(502, "unreachable");
  }
  if (accounts.length === 0) return fail(400, "no_teams");
  const acct = accountId ? accounts.find((a) => a.id === accountId) : accounts.length === 1 ? accounts[0] : null;
  if (!acct) return { kind: "choose", teams: accounts.map((a) => ({ id: a.id, name: a.name, plan: a.planSlug })) };

  // Credit endpoints are what Runway needs; fail now rather than after storing the token.
  try {
    await nf.credits(acct.slug);
  } catch {
    return fail(400, "no_credits");
  }

  const tokenEnc = await encryptToken(token);
  const [row] = await sql<{ id: string }>`
    INSERT INTO teams (netlify_account_id, slug, name, plan, token_enc)
    VALUES (${acct.id}, ${acct.slug}, ${acct.name}, ${acct.planSlug}, ${tokenEnc})
    ON CONFLICT (netlify_account_id) DO UPDATE SET slug = EXCLUDED.slug, name = EXCLUDED.name, plan = EXCLUDED.plan, token_enc = EXCLUDED.token_enc
    RETURNING id`;
  const teamId = Number(row.id);
  const cookie = await createSession(sql, teamId);
  await queueSnapshot(sql, teamId, origin);
  return { kind: "ok", teamName: acct.name, cookie };
}
