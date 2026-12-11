import type { Config } from "@netlify/functions";
import { randomId } from "../../lib/server/crypto.ts";
import { authorizeUrl, oauthConfig, redirect, stateCookie } from "../../lib/server/oauth.ts";

// GET /api/auth/start -> sends the user to Netlify to approve Runway.
export default async (req: Request) => {
  const cfg = oauthConfig();
  if (!cfg) return redirect("/connect?error=oauth_off");
  const state = randomId(24);
  return redirect(authorizeUrl(cfg, new URL(req.url).origin, state), [stateCookie(state)]);
};

export const config: Config = { path: "/api/auth/start", method: "GET" };
