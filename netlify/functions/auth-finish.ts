import type { Config } from "@netlify/functions";
import { connectWithToken } from "../../lib/server/connect.ts";
import { decryptToken } from "../../lib/server/crypto.ts";
import { db } from "../../lib/server/db.ts";
import { err } from "../../lib/server/http.ts";
import { clearAuthCookies, readPending } from "../../lib/server/oauth.ts";

// POST { accountId } -> finish a Netlify sign-in for the chosen team.
export default async (req: Request) => {
  const enc = readPending(req);
  if (!enc) return err(401, "The sign-in expired. Start again.");
  const body = (await req.json().catch(() => ({}))) as { accountId?: unknown };
  if (typeof body.accountId !== "string") return err(400, "Choose a team.");
  let token: string;
  try {
    token = await decryptToken(enc);
  } catch {
    return err(401, "The sign-in expired. Start again.");
  }
  const r = await connectWithToken(db(), token, body.accountId, new URL(req.url).origin);
  if (r.kind === "error") return err(r.status, r.message);
  if (r.kind === "choose") return err(400, "Choose one of the listed teams.");
  const h = new Headers({ "Content-Type": "application/json" });
  for (const c of [...clearAuthCookies(), r.cookie]) h.append("Set-Cookie", c);
  return new Response(JSON.stringify({ ok: true, team: { name: r.teamName } }), { headers: h });
};

export const config: Config = { path: "/api/auth/finish", method: "POST" };
