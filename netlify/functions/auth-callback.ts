import type { Config } from "@netlify/functions";
import { connectWithToken } from "../../lib/server/connect.ts";
import { encryptToken } from "../../lib/server/crypto.ts";
import { db } from "../../lib/server/db.ts";
import { clearAuthCookies, exchangeCode, oauthConfig, pendingCookie, redirect, stateMatches } from "../../lib/server/oauth.ts";

// GET /api/auth/callback?code&state -> Netlify sends the user back here after they approve (or decline).
export default async (req: Request) => {
  const url = new URL(req.url);
  const cfg = oauthConfig();
  if (!cfg) return redirect("/connect?error=oauth_off");
  if (url.searchParams.get("error")) return redirect("/connect?error=denied", clearAuthCookies());
  if (!stateMatches(req, url.searchParams.get("state"))) return redirect("/connect?error=state", clearAuthCookies());
  const code = url.searchParams.get("code");
  if (!code) return redirect("/connect?error=state", clearAuthCookies());

  let token: string;
  try {
    token = await exchangeCode(cfg, code, url.origin);
  } catch (e) {
    console.error(`auth-callback: ${e instanceof Error ? e.message : String(e)}`);
    return redirect("/connect?error=exchange", clearAuthCookies());
  }

  const r = await connectWithToken(db(), token, null, url.origin);
  if (r.kind === "ok") return redirect("/report", [...clearAuthCookies(), r.cookie]);
  if (r.kind === "choose") return redirect("/connect?choose=1", [clearAuthCookies()[0], pendingCookie(await encryptToken(token))]);
  return redirect(`/connect?error=${r.code}`, clearAuthCookies());
};

export const config: Config = { path: "/api/auth/callback", method: "GET" };
