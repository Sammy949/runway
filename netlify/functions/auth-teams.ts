import type { Config } from "@netlify/functions";
import { teamsFor } from "../../lib/server/connect.ts";
import { decryptToken } from "../../lib/server/crypto.ts";
import { err } from "../../lib/server/http.ts";
import { readPending } from "../../lib/server/oauth.ts";

// GET /api/auth/teams -> teams the just-approved Netlify account can see (token stays server side, in an encrypted cookie).
export default async (req: Request) => {
  const enc = readPending(req);
  if (!enc) return err(401, "The sign-in expired. Start again.");
  let token: string;
  try {
    token = await decryptToken(enc);
  } catch {
    return err(401, "The sign-in expired. Start again.");
  }
  const r = await teamsFor(token);
  if (!Array.isArray(r)) return err(r.kind === "error" ? r.status : 500, r.kind === "error" ? r.message : "Unexpected error.");
  return Response.json({ teams: r }, { headers: { "Cache-Control": "no-store" } });
};

export const config: Config = { path: "/api/auth/teams", method: "GET" };
