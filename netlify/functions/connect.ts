import type { Config } from "@netlify/functions";
import { connectWithToken } from "../../lib/server/connect.ts";
import { db } from "../../lib/server/db.ts";
import { err } from "../../lib/server/http.ts";

// POST { token, accountId? } -> connect with a pasted personal access token.
export default async (req: Request) => {
  let body: { token?: unknown; accountId?: unknown };
  try {
    body = await req.json();
  } catch {
    return err(400, "Send JSON: { token }");
  }
  const token = typeof body.token === "string" ? body.token.trim() : "";
  if (token.length < 20 || token.length > 200 || /\s/.test(token)) return err(400, "That doesn't look like a Netlify personal access token.");
  const accountId = typeof body.accountId === "string" ? body.accountId : null;

  const r = await connectWithToken(db(), token, accountId, new URL(req.url).origin);
  if (r.kind === "choose") return Response.json({ chooseTeam: r.teams }, { status: 300 });
  if (r.kind === "error") return err(r.status, r.message);
  return Response.json({ ok: true, team: { name: r.teamName } }, { headers: { "Set-Cookie": r.cookie } });
};

export const config: Config = { path: "/api/connect", method: "POST" };
